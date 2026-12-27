// Run deterministic turns in the compiled 289 world, with no client or audio.
import { writeSync } from 'node:fs'
import assert from 'node:assert/strict'
import '../dist/play.mjs'
const { default: World } = await import('../dist/runtime/engine/World.js')
const { default: Player } = await import('../dist/runtime/engine/entity/Player.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: SeqType } = await import('../dist/runtime/cache/config/SeqType.js')
const { default: NpcType } = await import('../dist/runtime/cache/config/NpcType.js')
const { default: VarNpcType } = await import('../dist/runtime/cache/config/VarNpcType.js')
const { NpcStat } = await import('../dist/runtime/engine/entity/NpcStat.js')
const { NpcMode } = await import('../dist/runtime/engine/entity/NpcMode.js')

const symbol = 'boss_night_warden'
const phase = VarNpcType.getId(symbol + '_phase')
const hit = ScriptProvider.getByName('[proc,test_warden_hit]')
const melee = SeqType.getId('human_sword_stab'),
  ranged = SeqType.getId('human_bow')
const bones = ObjType.getId('bones')
const drops = []
const addObj = World.addObj.bind(World)
World.addObj = (obj, receiver, duration) => {
  if (obj.type === bones) drops.push(receiver)
  return addObj(obj, receiver, duration)
}
const start = (World.currentTick += 50)
function fight(x, slot) {
  const boss = [...World.npcs].find((n) => n.type === NpcType.getId(symbol) && n.x === x)
  assert.ok(boss)
  const player = new Player('fighter' + slot, BigInt(slot), BigInt(slot))
  player.slot = slot
  player.uid = (slot << 11) | slot
  player.x = x
  player.z = 3219
  player.level = 0
  player.isActive = true
  World.players[slot] = player
  World.playerLoop.add(2130706433n, player)
  const attacks = [],
    transitions = []
  const animate = boss.playAnimation.bind(boss)
  boss.playAnimation = (seq, delay) => {
    animate(seq, delay)
    if (seq === boss.animId && (seq === melee || seq === ranged))
      attacks.push([World.currentTick - start, seq])
  }
  const say = boss.say.bind(boss)
  boss.say = (text) => {
    transitions.push(text)
    say(text)
  }
  return {
    boss,
    player,
    attacks,
    transitions,
    hp: () => boss.levels[NpcStat.HITPOINTS],
    phase: () => boss.getVar(phase),
    damage(amount) {
      player.executeScript(ScriptRunner.init(hit, player, boss, [amount]), true)
    },
  }
}
const a = fight(3221, 1),
  b = fight(3225, 2)
function turns(count) {
  for (let i = 0; i < count; i++) {
    World.currentTick++
    World.processNpcEventQueue()
    for (const { boss } of [a, b]) {
      boss.resetEntity(false)
      boss.turn()
    }
  }
}
a.damage(50)
b.damage(1)
turns(8)
assert.equal(a.hp(), 50)
assert.equal(a.phase(), 0)
assert.equal(b.phase(), 0)
assert.deepEqual(a.attacks, [
  [3, melee],
  [8, melee],
])
assert.deepEqual(b.attacks, a.attacks)
a.damage(42)
a.player.z += 3
turns(1)
assert.equal(a.hp(), 8)
assert.equal(a.phase(), 1)
assert.equal(a.boss.targetOp, NpcMode.APPLAYER2)
assert.equal(b.phase(), 0)
assert.deepEqual(a.transitions, ['No more "mercy"!'])
a.damage(-92)
assert.equal(a.hp(), 100)
turns(4)
assert.deepEqual(a.attacks.slice(2), [[13, ranged]])
assert.equal(a.boss.z, 3218)
a.damage(80)
turns(6)
assert.deepEqual(a.attacks.slice(2), [
  [13, ranged],
  [16, ranged],
  [19, ranged],
])
assert.equal(a.transitions.length, 1)
assert.deepEqual(b.attacks.slice(2), [
  [13, melee],
  [18, melee],
])
a.player.loggingOut = true
turns(6)
assert.equal(a.boss.target, null)
assert.equal(a.attacks.length, 5)
assert.equal(a.phase(), 1)
a.player.loggingOut = false
a.damage(1)
turns(3)
assert.equal(a.attacks.at(-1)[1], ranged)
assert.equal(a.attacks.length, 6)
assert.deepEqual(drops, [])
// A second lethal hit in the same queue must not create a second death.
for (const f of [a, b]) {
  f.damage(200)
  f.damage(200)
}
turns(5)
assert.equal(a.boss.isActive, false)
assert.equal(b.boss.isActive, false)
assert.equal(a.transitions.length, 1)
assert.equal(b.transitions.length, 0)
assert.deepEqual(drops.sort(), [1n, 2n])
turns(10)
for (const f of [a, b]) {
  assert.ok(f.boss.isActive)
  assert.equal(f.hp(), 100)
  assert.equal(f.phase(), 0)
  assert.equal(f.boss.heroPoints, null)
  assert.equal(f.boss.target, null)
  assert.ok(f.boss.getVar(VarNpcType.getId('npc_combat_xp_multiplier')) > 0)
}
a.player.z = 3219
a.damage(1)
b.damage(81)
turns(3)
assert.equal(a.attacks.at(-1)[1], melee)
assert.equal(b.attacks.at(-1)[1], ranged)
assert.equal(b.phase(), 1)
assert.equal(b.transitions.length, 1)
a.damage(49)
turns(1)
assert.equal(a.phase(), 0)
a.boss.setVar(VarNpcType.getId('npc_poison'), 6)
a.boss.setTimer(1)
turns(1)
assert.equal(a.hp(), 49)
assert.equal(a.phase(), 1)
assert.equal(a.transitions.length, 2)
assert.equal(drops.length, 2)
writeSync(1, 'Two wardens passed combat, rewards and respawn.\n')
process.exit(0)
