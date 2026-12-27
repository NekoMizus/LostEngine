// Drive the generated handlers in the compiled 289 world, without a client or audio.
import assert from 'node:assert/strict'
import '../dist/play.mjs'
const { default: World } = await import('../dist/runtime/engine/World.js')
const { changeLandCollision, isMapBlocked } = await import('../dist/runtime/engine/GameMap.js')
const { default: Environment } = await import('../dist/runtime/util/Environment.js')
const { default: Player } = await import('../dist/runtime/engine/entity/Player.js')
const { PlayerLoading } = await import('../dist/runtime/engine/entity/PlayerLoading.js')
const { default: Packet } = await import('../dist/runtime/io/Packet.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: NpcType } = await import('../dist/runtime/cache/config/NpcType.js')
const { default: LocType } = await import('../dist/runtime/cache/config/LocType.js')
const { default: VarPlayerType } = await import('../dist/runtime/cache/config/VarPlayerType.js')
const { default: VarNpcType } = await import('../dist/runtime/cache/config/VarNpcType.js')
const { default: CamReset } = await import('../dist/runtime/network/game/server/model/CamReset.js')

function run(p, name, target) {
  const script = ScriptProvider.getByName('[' + name + ']')
  assert.ok(script, name)
  assert.ok(target)
  p.executeScript(ScriptRunner.init(script, p, target), true)
}
const npc = (symbol, x) => [...World.npcs].find((n) => n.type === NpcType.getId(symbol) && n.startX === x)
const pos = (p) => [p.x, p.z, p.level]
const p = new Player('tester', 1n, 1n)
const messages = []
p.messageGame = (s) => messages.push(s)
const inv = InvType.getId('inv'),
  coins = ObjType.getId('coins')
const travel = (x) => run(p, 'opnpc1,travel_swift', npc('travel_swift', x))
const initial = pos(p)
travel(3221)
assert.match(messages.at(-1), /12 coins/)
assert.deepEqual(pos(p), initial)
p.invAdd(inv, coins, 24)
Environment.node.members = false
travel(3221)
assert.match(messages.at(-1), /members/)
assert.deepEqual(pos(p), initial)
assert.equal(p.invTotal(inv, coins), 24)
Environment.node.members = true
changeLandCollision(3232, 3218, 0, true)
travel(3221)
assert.match(messages.at(-1), /unavailable/)
assert.equal(p.invTotal(inv, coins), 24)
assert.deepEqual(pos(p), initial)
changeLandCollision(3232, 3218, 0, false)
travel(3221)
assert.deepEqual(pos(p), [3232, 3218, 0])
assert.equal(p.invTotal(inv, coins), 12)
travel(3233)
assert.deepEqual(pos(p), [3222, 3218, 0])
assert.equal(p.invTotal(inv, coins), 0)
run(p, 'opnpc1,travel_west', npc('travel_west', 3213))
assert.deepEqual(pos(p), [3227, 3237, 0])

run(p, 'opnpc1,island_ferryman', npc('island_ferryman', 3027))
assert.deepEqual(pos(p), [3103, 2951, 0])
run(p, 'opnpc1,island_ferryman', npc('island_ferryman', 3104))
assert.deepEqual(pos(p), [3027, 3211, 0])

const walker = npc('patrol_bank', 3218)
const other = npc('banker1', 3216)
assert.ok(other)
World.currentTick += 20
const step = () => {
  World.currentTick++
  walker.resetEntity(false)
  walker.turn()
  return pos(walker)
}
const circuit = [
  [3219, 3244],
  [3220, 3244],
  [3220, 3244],
  [3220, 3244],
  [3220, 3245],
  [3220, 3246],
  [3219, 3245],
  [3218, 3244],
]
for (let lap = 0; lap < 2; lap++) {
  for (const [x, z] of circuit) {
    assert.deepEqual(step(), [x, z, 0])
    if (lap === 1 && x === 3219 && z === 3244) {
      walker.vars[VarNpcType.getId('npc_lastcombat')] = World.currentTick
      for (let i = 0; i < 7; i++) assert.deepEqual(step(), [x, z, 0])
    }
  }
}
assert.deepEqual(pos(other), [3216, 3243, 0])
assert.ok(other.timerInterval <= 0)
// Enclose the walker for longer than the native patrol's stuck timeout.
const ring = []
for (let x = 3217; x <= 3219; x++)
  for (let z = 3243; z <= 3245; z++)
    if ((x !== 3218 || z !== 3244) && !isMapBlocked(x, z, 0)) {
      changeLandCollision(x, z, 0, true)
      ring.push([x, z])
    }
for (let tick = 0; tick < 40; tick++) assert.deepEqual(step(), [3218, 3244, 0])
for (const [x, z] of ring) changeLandCollision(x, z, 0, false)
assert.deepEqual(step(), [3219, 3244, 0])

let resets = 0
p.write = (m) => {
  if (m instanceof CamReset) resets++
}
const watch = () => run(p, 'opnpc1,cutscene_castle', npc('cutscene_castle', 3220))
function tick() {
  p.resetEntity(false)
  World.currentTick++
  if (p.delayed && World.currentTick >= p.delayedUntil) p.delayed = false
  if (!p.delayed && p.activeScript) p.executeScript(p.activeScript, true, true)
  p.processTimers(0)
}
function cameras() {
  const frames = [...p.cameraPackets.all()].map((c) => [c.type, c.camX, c.camZ, c.height])
  p.cameraPackets.clear()
  return frames
}
p.x = 3220
p.z = 3224
const here = pos(p)
for (let i = 1; i <= 2; i++) {
  watch()
  assert.deepEqual(cameras(), [
    [0, 3220, 3221, 480],
    [1, 3222, 3227, 120],
  ])
  assert.equal(messages.at(-1), 'Castle: Hello!')
  assert.ok(!p.canAccess())
  tick()
  tick()
  assert.deepEqual(cameras(), [])
  tick()
  assert.deepEqual(cameras(), [
    [0, 3226, 3222, 480],
    [1, 3223, 3229, 120],
  ])
  assert.equal(messages.at(-1), 'Castle: Bye!')
  tick()
  tick()
  assert.ok(!p.canAccess())
  tick()
  assert.equal(resets, i)
  assert.ok(p.canAccess())
  assert.deepEqual(pos(p), here)
  assert.equal(p.timers.size, 0)
}
watch()
p.x++
tick()
assert.equal(resets, 3)
assert.ok(p.canAccess())
watch()
// If an interruption drops the suspended script, its cleanup timer still runs.
p.activeScript = null
tick()
assert.equal(resets, 4)
assert.equal(p.timers.size, 0)
assert.ok(p.canAccess())
p.resetEntity(false)
p.queueWaypoint(3220, 3224)
assert.ok(p.updateMovement())
assert.deepEqual(pos(p), here)

const otherPlayer = new Player('runner', 2n, 2n)
const pillars = ['course_sprint', 'course_sprint_check_1', 'course_sprint_check_2', 'course_sprint_finish']
const tag = (x, runner = p, op = 1) => {
  const i = (x - 3218) / 2
  const id = LocType.getId(pillars[i])
  assert.equal(LocType.get(id).name, 'Sprint - ' + ['Start', 'Check 1', 'Check 2', 'Finish'][i])
  run(runner, 'oploc' + op + ',' + pillars[i], World.getLoc(x, 3228, 0, id))
}
const progress = (runner) => runner.getVar(VarPlayerType.getId('course_sprint_next'))
tag(3218)
tag(3218, otherPlayer)
World.currentTick += 2
tag(3218)
assert.match(messages.at(-1), /Already/)
tag(3224)
assert.match(messages.at(-1), /missed/)
tag(3222)
assert.equal(progress(p), 1)
tag(3220)
assert.equal(progress(p), 2)
assert.equal(progress(otherPlayer), 1)
tag(3222)
World.currentTick += 5
tag(3224)
assert.deepEqual(messages.slice(-2), ['Well done!', 'Time: 7 ticks.'])
assert.deepEqual(pos(p), [3225, 3228, 0])
assert.equal(progress(p), 0)
tag(3224)
assert.match(messages.at(-1), /start first/)
tag(3218)
tag(3220, p, 2)
assert.equal(progress(p), 0)
assert.equal(p.timers.size, 0)
tag(3218)
World.currentTick += 20
p.processTimers(0)
assert.match(messages.at(-1), /Time is up/)
assert.equal(progress(p), 0)
tag(3220, otherPlayer)
assert.equal(progress(otherPlayer), 0)
tag(3218)
tag(3220)
const rejoined = PlayerLoading.load('tester', new Packet(p.save()), null)
assert.equal(progress(rejoined), 0)
assert.equal(rejoined.timers.size, 0)
process.exit(0)
