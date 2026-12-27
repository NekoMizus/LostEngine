// Exercise the compiled chisel handler with separate players so the level dialogue can stay open.
import assert from 'node:assert/strict'
import '../dist/play.mjs'
const { default: Player } = await import('../dist/runtime/engine/entity/Player.js')
const { PlayerStat } = await import('../dist/runtime/engine/entity/PlayerStat.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: Trigger } = await import('../dist/runtime/engine/script/ServerTriggerType.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: SeqType } = await import('../dist/runtime/cache/config/SeqType.js')
const inv = InvType.getId('inv')
const chisel = ObjType.getId('chisel')
const input = ObjType.getId('uncut_diamond')
const output = ObjType.getId('diamond')
const script = ScriptProvider.getByTriggerSpecific(Trigger.OPHELDU, chisel)
const stat = PlayerStat.CRAFTING
for (const level of [44, 45]) {
  const player = new Player('gemtester', 1n, 1n)
  player.setLevel(stat, level)
  const before = player.stats[stat]
  player.invAdd(inv, chisel, 1)
  player.invAdd(inv, input, 1)
  player.lastItem = chisel
  player.lastUseItem = input
  player.executeScript(ScriptRunner.init(script, player), true)
  assert.equal(player.invTotal(inv, chisel), 1)
  assert.equal(player.invTotal(inv, input), level === 44 ? 1 : 0)
  assert.equal(player.invTotal(inv, output), level === 44 ? 0 : 1)
  assert.equal(player.stats[stat] - before, level === 44 ? 0 : 1125)
  if (level === 44) assert.ok(player.activeScript, 'Level dialogue did not open')
  else assert.equal(player.animId, SeqType.getId('human_diamondcutting'))
}
process.exit(0)
