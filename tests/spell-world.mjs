// Observe the compiled cast before hit rolls can select the success or splash effect.
import assert from 'node:assert/strict'
import '../dist/play.mjs'
const { default: Player } = await import('../dist/runtime/engine/entity/Player.js')
const { default: World } = await import('../dist/runtime/engine/World.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: SpotanimType } = await import('../dist/runtime/cache/config/SpotanimType.js')
const { default: DbRowType } = await import('../dist/runtime/cache/config/DbRowType.js')
const player = new Player('spelltester', 1n, 1n)
const target = [...World.npcs].find((n) => n.width === 1 && n.length === 1 && n.level === 0)
assert.ok(target)
player.level = target.level
player.x = target.x + 4
player.z = target.z
const inv = InvType.getId('inv')
for (const rune of ['airrune', 'mindrune']) player.invAdd(inv, ObjType.getId(rune), 1)
const cast = ScriptProvider.getByName('[proc,pvm_spell_cast]')
assert.ok(cast)
const projectiles = []
const send = World.mapProjAnim.bind(World)
World.mapProjAnim = (...args) => {
  projectiles.push(args.slice(6))
  send(...args)
}
player.executeScript(
  ScriptRunner.init(cast, player, target, [DbRowType.getId('magic_spell_wind_strike')]),
  true,
)
assert.equal(player.spotanimId, SpotanimType.getId('windstrike_casting'))
assert.deepEqual(projectiles, [[SpotanimType.getId('waterstrike_travel'), 43, 31, 51, 86, 16, 64]])
assert.equal(player.invTotal(inv, ObjType.getId('mindrune')), 0)
process.exit(0)
