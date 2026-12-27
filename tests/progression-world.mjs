// Run the actual tree interaction at its action tick with a guaranteed success roll.
import assert from 'node:assert/strict'
import '../dist/play.mjs'
const {
  default: Player,
  getExpByLevel,
  getLevelByExp,
} = await import('../dist/runtime/engine/entity/Player.js')
const { PlayerStat } = await import('../dist/runtime/engine/entity/PlayerStat.js')
const { default: World } = await import('../dist/runtime/engine/World.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: Trigger } = await import('../dist/runtime/engine/script/ServerTriggerType.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: LocType } = await import('../dist/runtime/cache/config/LocType.js')
const { default: VarPlayerType } = await import('../dist/runtime/cache/config/VarPlayerType.js')

const thresholds = JSON.parse(process.argv[2])
for (let level = 2; level <= 99; level++) {
  assert.equal(getExpByLevel(level), thresholds[level])
  assert.equal(getLevelByExp(thresholds[level] - 1), level - 1)
  assert.equal(getLevelByExp(thresholds[level]), level)
}
const inv = InvType.getId('inv')
const tree = LocType.getByName('tree')
const loc = World.getLoc(3217, 3241, 0, tree.id)
assert.ok(loc)
const script = ScriptProvider.getByTrigger(Trigger.OPLOC1, tree.id, tree.category)
const player = new Player('treetester', 1n, 1n)
const stat = PlayerStat.WOODCUTTING
player.setLevel(stat, 50)
const before = player.stats[stat]
player.invAdd(inv, ObjType.getId('rune_axe'), 1)
player.setVar(VarPlayerType.getId('action_delay'), World.currentTick)
player.executeScript(ScriptRunner.init(script, player, loc), true)
assert.equal(player.invTotal(inv, ObjType.getId('logs')), 1)
assert.equal(player.stats[stat] - before, 325)
process.exit(0)
