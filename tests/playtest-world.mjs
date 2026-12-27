// Test-only driver. The two players are ordinary muted clients. Exercise the compiled
// handlers and observe server events without adding any commands to the editor.
import '../dist/play.mjs'
const { NetworkPlayer } = await import('../dist/runtime/engine/entity/NetworkPlayer.js')
const { default: world } = await import('../dist/runtime/engine/World.js')
const { default: provider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: runner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: NpcType } = await import('../dist/runtime/cache/config/NpcType.js')
const { default: VarPlayerType } = await import('../dist/runtime/cache/config/VarPlayerType.js')
const { default: Component } = await import('../dist/runtime/cache/config/Component.js')
const { default: IfSetText } = await import('../dist/runtime/network/game/server/model/IfSetText.js')
const { default: IfButton } = await import('../dist/runtime/network/game/client/handler/IfButtonHandler.js')
const { default: InvButton } = await import('../dist/runtime/network/game/client/handler/InvButtonHandler.js')
const { default: Resume } =
  await import('../dist/runtime/network/game/client/handler/ResumePauseButtonHandler.js')

const messages = []
const write = NetworkPlayer.prototype.write
NetworkPlayer.prototype.write = function (m) {
  if (m instanceof IfSetText && m.text) messages.push(m.text)
  return write.call(this, m)
}
const inv = InvType.getId('inv')
const variable = (name) => VarPlayerType.getId(name)
const npc = (name) => [...world.npcs].find((n) => n?.type === NpcType.getId(name))
const read = (p, name) => p.getVar(variable(name))
const button = (p, component) => new IfButton().handle({ com: Component.getId(component) }, p)
const execute = (script, p, target) =>
  p.executeScript(runner.init(provider.getByName(script), p, target), true)

function rolls(p) {
  const warrior = npc('al_kharid_warrior')
  function run(proc, args = []) {
    const state = runner.init(provider.getByName('[proc,' + proc + ']'), p, warrior, args)
    runner.execute(state)
    if (state.isp) return state.popInt()
  }
  p.levels.fill(20, 0, 4)
  p.invClear(InvType.getId('worn'))
  p.invSet(InvType.getId('worn'), ObjType.getId('bronze_sword'), 1, 3)
  p.setVar(variable('com_mode'), 2)
  run('player_combat_stat')
  return {
    player: ['com_slashattack', 'com_slashdef', 'com_maxhit'].map((key) => read(p, key)),
    npc: [run('npc_melee_attack_roll'), run('npc_defence_roll_specific', [1]), run('npc_melee_maxhit')],
  }
}
function trade(a, b) {
  const players = [a, b]
  for (const [i, p] of players.entries()) execute('[opplayer4,_]', p, players[1 - i])
  for (const [i, p] of players.entries()) {
    const obj = ObjType.getId(i ? 'knife' : 'egg')
    if (!new InvButton().handle({ com: Component.getId('tradeside:inv'), op: 1, obj, slot: 0 }, p))
      throw Error('Offer failed · ' + i)
  }
  for (const com of ['trademain:accept', 'tradeconfirm:accept'])
    for (const p of players) if (!button(p, com)) throw Error('Cannot accept · ' + com)
}

process.on('message', ({ fixture, id }) => {
  if (!fixture) return
  try {
    const [a, b] = ['apple', 'berry'].map((user) => world.players.find((p) => p?.username === user))
    messages.length = 0
    const snapshot = (p) => ({
      tile: [p.x, p.z, p.level],
      quest: read(p, 'cookquest'),
      xp: [...p.stats],
      items: ['egg', 'knife', 'coins'].map((name) => p.invTotal(inv, ObjType.getId(name))),
    })
    if (fixture === 'ready')
      for (const p of [a, b]) {
        p.closeModal()
        p.invClear(inv)
      }
    if (fixture === 'damage') a.levels[3] = 2
    if (fixture === 'trade') trade(a, b)
    if (fixture === 'talk') {
      a.closeModal()
      execute('[opnpc1,cook]', a, npc('cook'))
    }
    if (fixture === 'continue') new Resume().handle({}, a)
    if (fixture === 'journal') {
      a.closeModal()
      button(a, 'questlist:cook')
    }
    const combat = fixture === 'rolls' ? rolls(a) : undefined
    process.send({ id, reply: { a: snapshot(a), b: snapshot(b), messages, combat } })
  } catch (e) {
    process.send({ id, error: e.message })
  }
})
