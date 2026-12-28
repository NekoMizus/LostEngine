// Bundled beside the normal and debug Engine adapters. Only the reviewed layout
// provides bindings. A browser may select an orb and an action, never a player,
// component, script or arbitrary variable to read or write.
import fs from 'node:fs'
import {
  checkPrayerSet,
  hasPrayers,
  hudData,
  hudView,
  isHudRequest,
  prefName,
  validateHud,
} from '../../packages/formats/hud.ts'

export function hudChannel(actions, limit) {
  const sessions = new WeakMap()
  const layout = JSON.stringify(hudView(actions.layout))
  function connected(client) {
    return client.state === 1 && client.player?.client === client
  }
  function sessionFor(player) {
    const client = player.client
    const session = sessions.get(client)
    if (session?.player === player && client.player === player && connected(client)) return session
  }
  return {
    receive(client, socket, bytes) {
      if (!connected(client) || bytes.length > 256) return
      const message = bytes.toString('utf8')
      const session = sessions.get(client)
      if (!session || session.player !== client.player) {
        if (message === 'hud:hello')
          sessions.set(client, { player: client.player, socket, queue: [], last: '' })
        return
      }
      if (session.socket !== socket || session.queue.length >= limit || !message.startsWith('hud:')) return
      try {
        const request = JSON.parse(message.slice(4))
        if (isHudRequest(request)) session.queue.push(request)
      } catch {
        /* Ignore malformed frames without affecting the binary stream. */
      }
    },
    input(player) {
      const session = sessionFor(player)
      if (!session || !session.queue.length) return
      const requests = session.queue.splice(0)
      for (const request of requests) {
        if (player.userLimit >= limit || sessionFor(player) !== session) break
        player.userLimit++
        actions.use(player, request)
      }
    },
    output(player) {
      const session = sessionFor(player)
      if (!session || session.socket.readyState !== 1 || session.socket.bufferedAmount > 65536) return
      const state = JSON.stringify(actions.status(player))
      if (state === session.last) return
      const initial = session.last ? '' : '"layout":' + layout + ','
      session.socket.send('hud:{' + initial + '"state":' + state + '}')
      session.last = state
    },
  }
}

export async function hudActions(layout) {
  const { orbs, prayers } = layout
  validateHud({ version: layout.version, orbs })
  // Resolve symbols against this world's compiled tables, including generated IDs.
  const { default: Env } = await import('#/util/Environment.js')
  const { default: Component } = await import('#/cache/config/Component.js')
  const { default: Varp } = await import('#/cache/config/VarPlayerType.js')
  const { default: Varbit } = await import('#/cache/config/VarBitType.js')
  const { default: Obj } = await import('#/cache/config/ObjType.js')
  const { default: Param } = await import('#/cache/config/ParamType.js')
  const { default: Inv } = await import('#/cache/config/InvType.js')
  const { default: Row } = await import('#/cache/config/DbRowType.js')
  const { default: Scripts } = await import('#/engine/script/ScriptProvider.js')
  const { default: Runner } = await import('#/engine/script/ScriptRunner.js')
  const { default: State } = await import('#/engine/script/ScriptState.js')
  const { PlayerStatMap } = await import('#/engine/entity/PlayerStat.js')
  const { default: IfButton } = await import('#/network/game/client/model/IfButton.js')
  const { default: IfButtonHandler } = await import('#/network/game/client/handler/IfButtonHandler.js')
  const handler = new IfButtonHandler()
  function id(type, name) {
    const value = type.getId(name)
    if (value < 0) throw Error('Missing HUD binding: ' + name)
    return value
  }
  function reader(metric) {
    if (metric === null) return () => 0
    if (typeof metric === 'number') return () => metric
    if (metric === 'run') return (p) => Math.floor(p.runenergy / 100)
    if (metric === 'special') {
      const index = id(Varp, 'sa_energy')
      return (p) => Math.floor(p.getVar(index) / 10)
    }
    const [type, name] = metric.split(':')
    if (type === 'stat' || type === 'base') {
      const index = PlayerStatMap.get(name.toUpperCase())
      if (index === undefined) throw Error('Unknown HUD stat ' + name)
      return (p) => (type === 'stat' ? p.levels[index] : p.baseLevels[index])
    }
    const index = id(type === 'varp' ? Varp : Varbit, name)
    return (p) => (type === 'varp' ? p.getVar(index) : p.getVarBit(index))
  }
  function proc(name) {
    const script = Scripts.getByName('[proc,' + name + ']')
    if (!script) throw Error('Missing HUD procedure ' + name)
    return script
  }
  function custom(name) {
    const script = proc(name)
    if (script.intArgCount || script.stringArgCount) throw Error('Expected no arguments for ' + name)
    return script
  }
  function check(p, name, args = []) {
    const state = Runner.init(proc(name), p, null, args)
    return p.runScript(state, true) === State.FINISHED && state.popInt() === 1
  }
  const bound = orbs.map((o) => {
    for (const action of o.actions) if (action.kind === 'script') custom(action.procedure)
    const primary = o.selectable ? id(Varp, prefName(o, 'default')) : -1
    const selection = hasPrayers(o) ? id(Varp, prefName(o, 'prayers')) : -1
    return {
      o,
      primary,
      selection,
      current: reader(o.metric),
      maximum: reader(o.metric ? o.maximum : 0),
      chosen(p) {
        const saved = primary >= 0 ? p.getVar(primary) : 0
        return o.actions.find((a) => a.id === saved) ?? o.actions.find((a) => a.id === o.primary)
      },
    }
  })
  const prayerLevel = reader('base:prayer')
  const buttons = prayers.map(({ symbol, row }, i) => ({
    variable: id(Varp, 'prayer' + i),
    row: id(Row, row),
    com: id(Component, 'prayer:' + symbol),
  }))
  const activePrayers = (p) => buttons.reduce((mask, b, i) => mask | (p.getVar(b.variable) ? 1 << i : 0), 0)
  const special = orbs.some((o) => o.actions.some((a) => a.kind === 'special'))
  const spec = special
    ? { worn: id(Inv, 'worn'), weapon: id(Param, 'specwep'), active: id(Varp, 'sa_attack') }
    : null
  const available = (p) =>
    p.canAccess() && p.modalSide === -1 && !p.activeScript && p.tabs.some((id) => id !== -1)
  function status(p) {
    const mask = activePrayers(p)
    return {
      orbs: bound.map((b) => {
        const action = b.chosen(p)
        const selected = b.selection >= 0 ? p.getVar(b.selection) : 0
        const active =
          action?.kind === 'run'
            ? p.run === 1
            : action?.kind === 'prayers'
              ? !!selected && selected === mask
              : action?.kind === 'special' && p.getVar(spec.active) === 1
        return {
          value: b.current(p),
          maximum: b.maximum(p),
          primary: action?.id ?? 0,
          prayers: selected,
          active,
        }
      }),
      members: Env.node.members,
      prayerLevel: prayerLevel(p),
      enabled: available(p),
    }
  }

  const unavailable = (p) => p.messageGame('That HUD action is unavailable right now.')
  function click(p, com) {
    if (com < 0 || !handler.handle(new IfButton(com), p)) unavailable(p)
  }
  function prayerError(p, mask) {
    return checkPrayerSet(prayers, mask, prayerLevel(p), Env.node.members)
  }
  function quickPrayers(p, selected) {
    if (!selected) return p.messageGame('Right-click the orb to set up quick prayers first.')
    const active = activePrayers(p)
    const target = selected === active ? 0 : selected
    const error = prayerError(p, target)
    if (error) return p.messageGame(error)
    // Preflight every activation before deactivating anything. Use the normal
    // buttons for timer changes, head icons, stat updates and drain accounting.
    for (const [i, b] of buttons.entries()) {
      if (!p.isComponentVisible(Component.get(b.com))) return unavailable(p)
      if (target & (1 << i) && !check(p, 'prayer_checks', [b.row])) return
    }
    for (const changes of [active & ~target, target & ~active]) {
      for (const [i, b] of buttons.entries()) if (changes & (1 << i)) click(p, b.com)
    }
  }
  function specialAttack(p) {
    const weapon = p.invGetSlot(spec.worn, 3)
    if (!Env.node.members || !weapon || Obj.get(weapon.id).params.get(spec.weapon) !== 1)
      return p.messageGame('Equip a weapon with a special attack first.')
    const root = p.tabs[0] >= 0 ? Component.get(p.tabs[0])?.comName : ''
    if (!/^combat_\w+$/.test(root)) return unavailable(p)
    if (!p.getVar(spec.active) && (!check(p, 'duel_arena_spec_check') || !check(p, 'sa_enough_energy')))
      return
    click(p, Component.getId(root + ':specbar'))
  }
  function use(p, request) {
    const b = bound.find((b) => b.o.id === request.orb)
    if (!b) return
    if (!available(p)) return unavailable(p)
    const { kind, action, mask } = request
    if (kind === 'prayers' && b.selection >= 0) {
      const error = prayerError(p, mask)
      if (error) return p.messageGame(error)
      p.setVar(b.selection, mask)
      return
    }
    const chosen = b.o.actions.find((a) => a.id === action)
    if (kind === 'default') {
      if (b.primary >= 0 && (action === 0 || chosen)) p.setVar(b.primary, action)
      return
    }
    const a = action === undefined ? b.chosen(p) : chosen
    if (kind !== 'use' || !a) return
    if (a.kind === 'prayers') quickPrayers(p, p.getVar(b.selection))
    if (a.kind === 'run') click(p, Component.getId(p.run ? 'controls:com_4' : 'controls:com_5'))
    if (a.kind === 'special') specialAttack(p)
    if (a.kind === 'script') p.executeScript(Runner.init(custom(a.procedure), p), true)
  }
  return { layout, status, use }
}

export const hud = {
  async start(fastify, supported) {
    if (!fs.existsSync(hudData)) return
    const layout = JSON.parse(fs.readFileSync(hudData, 'utf8'))
    if (!layout) return
    if (!supported) throw Error('This Engine lacks the supported HUD input and output hooks.')
    const { default: Category } = await import('#/network/game/client/ClientGameProtCategory.js')
    Object.assign(hud, hudChannel(await hudActions(layout), Category.USER_EVENT.limit))
    // A managed readiness probe loads world data only and has no operator template.
    const file = 'view/client.ejs'
    if (!fs.existsSync(file)) return
    const template = fs.readFileSync(file, 'utf8')
    const constructor = /new Client\(<%= nodeid %>, <%= lowmem %>, <%= members %>\);/
    if (!constructor.test(template) || !template.includes('id="game"') || !template.includes('id="canvas"'))
      throw Error('HUD requires the supported LostCity client template.')
    const js = fs.readFileSync(new URL('./hud-player.js', import.meta.url))
    fastify.get('/hud-player.js', (_req, reply) => reply.type('text/javascript').send(js))
    fs.writeFileSync(
      file,
      template
        .replace(
          "let element = document.getElementById('canvas');",
          "let element = document.getElementById('game');",
        )
        .replace(
          constructor,
          "const client = $&\n            import('./hud-player.js').then(m => m.mountHud(client));",
        ),
    )
  },
}
