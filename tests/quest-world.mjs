// Drive the compiled quest through the connected test player and normal button handlers.
import '../dist/play.mjs'
const { NetworkPlayer } = await import('../dist/runtime/engine/entity/NetworkPlayer.js')
const { default: World } = await import('../dist/runtime/engine/World.js')
const { default: ScriptProvider } = await import('../dist/runtime/engine/script/ScriptProvider.js')
const { default: ScriptRunner } = await import('../dist/runtime/engine/script/ScriptRunner.js')
const { default: InvType } = await import('../dist/runtime/cache/config/InvType.js')
const { default: ObjType } = await import('../dist/runtime/cache/config/ObjType.js')
const { default: NpcType } = await import('../dist/runtime/cache/config/NpcType.js')
const { default: VarPlayerType } = await import('../dist/runtime/cache/config/VarPlayerType.js')
const { default: IfSetText } = await import('../dist/runtime/network/game/server/model/IfSetText.js')

const { default: Component } = await import('../dist/runtime/cache/config/Component.js')
const { default: IfButtonHandler } =
  await import('../dist/runtime/network/game/client/handler/IfButtonHandler.js')
const { default: ResumePauseButtonHandler } =
  await import('../dist/runtime/network/game/client/handler/ResumePauseButtonHandler.js')
const { default: IfSetColour } = await import('../dist/runtime/network/game/server/model/IfSetColour.js')
const write = NetworkPlayer.prototype.write
NetworkPlayer.prototype.write = function (m) {
  if (m instanceof IfSetText && m.text) process.send({ text: m.text })
  if (m instanceof IfSetColour && m.component === Component.getId('questlist:quest_fresh_baking'))
    process.send({ colour: m.colour })
  return write.call(this, m)
}
const inv = InvType.getId('inv')
const egg = ObjType.getId('egg')
const flour = ObjType.getId('pot_flour')
const coins = ObjType.getId('coins')
const filler = ObjType.getId('knife')
process.on('message', (command) => {
  const p = World.players.find((p) => p?.username === 'baker')
  if (!p) return process.send({ state: World.logoutRequests.size ? 'saving' : 'offline' })
  if (command === 'logout') p.requestLogout = true
  if (command === 'full') {
    p.invClear(inv)
    p.invAdd(inv, egg, 2)
    p.invAdd(inv, flour, 1)
    p.invAdd(inv, filler, 25)
  }
  if (command === 'deliver') p.invDel(inv, filler, 1)
  if (command === 'continue') new ResumePauseButtonHandler().handle({}, p)
  if (command === 'journal') p.closeModal()
  if (['accept', 'decline', 'journal'].includes(command)) {
    const name =
      command === 'journal'
        ? 'questlist:quest_fresh_baking'
        : command === 'accept'
          ? 'multi2:com_1'
          : 'multi2:com_2'
    new IfButtonHandler().handle({ com: Component.getId(name) }, p)
  }
  if (['talk', 'full', 'deliver'].includes(command)) {
    p.closeModal()
    const script = ScriptProvider.getByName('[opnpc1,seth]')
    const npc = [...World.npcs].find((n) => n.type === NpcType.getId('seth'))
    p.executeScript(ScriptRunner.init(script, p, npc), true)
  }
  process.send({
    state: [
      p.getVar(VarPlayerType.getId('quest_fresh_baking')),
      p.invTotal(inv, egg),
      p.invTotal(inv, flour),
      p.invTotal(inv, coins),
    ],
  })
})
