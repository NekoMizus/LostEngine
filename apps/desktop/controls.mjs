import fs from 'node:fs'
import path from 'node:path'
import { checkCommand, cookStages } from '../../packages/core/playtest.ts'
import { installDebugger } from './debugger.mjs'
import { replaceScripts } from './reload.mjs'

const connected = (p) => p?.isActive && !p.loggingOut && p.client?.state === 1
const near = (a, b) => a.level === b.level && Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) <= 24

// Runtime handles expire when an index is reused, an NPC respawns or a player reconnects.
export function observer(world, NpcType, ZoneMap) {
  let serial = 0
  const seen = new WeakMap()
  const remove = world.removeNpc
  world.removeNpc = function (npc, ...args) {
    seen.delete(npc)
    return remove.call(this, npc, ...args)
  }
  function identity(e) {
    const npc = e.nid !== undefined
    const key = npc ? e : e.client
    let state = seen.get(key)
    if (!state) {
      const handle = (npc ? 'n' + e.nid : 'p' + e.slot) + '-' + ++serial
      state = { handle }
      seen.set(key, state)
    }
    return state
  }
  function lookup(handle) {
    const i = +handle.slice(1, handle.indexOf('-'))
    const e = handle[0] === 'p' ? world.players[i] : world.getNpc(i)
    if (handle[0] === 'p' ? !connected(e) : !e?.isActive) return { lost: 'despawned' }
    return identity(e).handle === handle ? { entity: e } : { lost: 'reused' }
  }
  function describe(e) {
    const npc = e.nid !== undefined
    const record = identity(e)
    const { x, z, level } = e
    const moving =
      e.hasWaypoints() ||
      (record.x !== undefined && (record.x !== x || record.z !== z || record.level !== level))
    Object.assign(record, { x, z, level })
    return {
      handle: record.handle,
      index: npc ? e.nid : e.slot,
      kind: npc ? 'npc' : 'player',
      name: String(npc ? NpcType.get(e.type)?.name || 'NPC' : e.displayName).slice(0, 64),
      ...(npc ? { type: e.type, spawn: { x: e.startX, z: e.startZ, level: e.startLevel } } : {}),
      x,
      z,
      level,
      moving,
      health: e.levels[3],
      maxHealth: e.baseLevels[3],
    }
  }
  function sample({ center, track }) {
    const tracked = track && lookup(track)
    const origin = tracked?.entity || center
    const entities = world.players
      .filter((p) => connected(p) && near(origin, p))
      .slice(0, 16)
      .map(describe)
    if (origin.nid !== undefined) entities.unshift(describe(origin))
    const { x, z, level } = origin
    for (let dx = Math.max(0, x - 24); dx <= Math.min(16383, x + 24); dx = (dx | 7) + 1) {
      for (let dz = Math.max(0, z - 24); dz <= Math.min(16383, z + 24); dz = (dz | 7) + 1) {
        // Reading the existing zone table avoids creating zones in unexplored terrain.
        const zone = world.gameMap.zonemap.zones.get(ZoneMap.zoneIndex(dx, dz, level))
        if (!zone) continue
        for (const npc of zone.getAllNpcsUnsafe()) {
          if (npc !== origin && npc.isActive && near(origin, npc)) entities.push(describe(npc))
          if (entities.length >= 96) return { entities, lost: tracked?.lost }
        }
      }
    }
    return { entities, lost: tracked?.lost }
  }
  return {
    sample,
    players: () => world.players.filter(connected).slice(0, 16).map(describe),
    player(handle) {
      const p = lookup(handle).entity
      if (!p) throw Error('Player disconnected or replaced. Select the player again.')
      return p
    },
  }
}

export function cookQuest(VarPlayerType, ScriptVarType, root) {
  const original = new WeakMap()
  let id
  function resolve() {
    const variable = VarPlayerType.getByName('cookquest')
    if (!variable || variable.scope !== VarPlayerType.SCOPE_PERM || variable.type !== ScriptVarType.INT)
      throw Error('Missing persistent integer %cookquest.')
    const file = path.join(root, 'scripts/general/configs/quest.constant')
    const constants = fs.existsSync(file)
      ? fs.readFileSync(file, 'utf8').match(/^\s*\^cook_complete\s*=.*$/gm)
      : []
    if (constants?.length !== 1 || !/^\s*\^cook_complete\s*=\s*2\s*(?:\/\/.*)?$/.test(constants[0]))
      throw Error('Expected ^cook_complete = 2 in quest.constant.')
    return variable.id
  }
  return (p, c) => {
    id ??= resolve()
    const current = p.getVar(id)
    if (!Number.isInteger(current) || !cookStages[current])
      throw Error('Unknown %cookquest value · ' + current)
    const key = p.client
    if (c.kind === 'quest') return { quest: { current, original: original.get(key) } }
    if (c.expected !== current) throw Error('Quest stage changed. Refresh before applying.')
    const next = c.value === 'restore' ? original.get(key) : c.value
    if (!Number.isInteger(next) || !cookStages[next]) throw Error('No stage to restore for this player.')
    if (!original.has(key)) original.set(key, current)
    p.setVar(id, next)
    return {
      message: "Cook's Assistant · " + cookStages[current] + ' → ' + cookStages[next],
      quest: { current: next, original: original.get(key) },
    }
  }
}

export async function attachWorld(world, load, port, send, gate) {
  if (typeof world.processWorld !== 'function' || typeof world.removeNpc !== 'function')
    throw Error('Live tools require the revision 289 world tick and NPC lifecycle.')
  const controls = process.env.LOSTENGINE_CONTROLS === '1'
  const { default: NpcType } = await load('cache/config/NpcType')
  const { default: ZoneMap } = await load('engine/zone/ZoneMap')
  const { default: ObjType } = await load('cache/config/ObjType')
  const { default: InvType } = await load('cache/config/InvType')
  const { default: VarPlayerType } = await load('cache/config/VarPlayerType')
  const { default: ScriptVarType } = await load('cache/config/ScriptVarType')
  const { default: provider } = await load('engine/script/ScriptProvider')
  const { default: Packet } = await load('io/Packet')
  const { default: runner } = await load('engine/script/ScriptRunner')
  const { ScriptOpcode } = await load('engine/script/ScriptOpcode')
  const { Inventory } = await load('engine/Inventory')
  const { isZoneAllocated, isMapBlocked, isFlagged } = await load('engine/GameMap')
  const { CollisionFlag } = await load('engine/routefinder/flags')
  const live = observer(world, NpcType, ZoneMap)
  const quest = cookQuest(VarPlayerType, ScriptVarType, 'content')
  const debug = gate && installDebugger(provider, gate, send)
  function execute(c) {
    if (c.kind === 'reload' && !gate) {
      if (!Array.isArray(provider.scripts) || typeof provider.parse !== 'function')
        throw Error('This Engine requires a restart to update scripts.')
      return replaceScripts(c.stage, provider, Packet, runner)
    }
    checkCommand(c, controls, !!gate)
    if (c.kind === 'break') return debug.toggle(c)
    if (c.kind === 'sample') return live.sample(c)
    if (c.kind === 'players') return { entities: live.players() }
    const p = live.player(c.player)
    if (c.kind === 'quest' || c.kind === 'stage') return quest(p, c)
    if (c.kind === 'teleport') {
      const { x, z, level } = c.tile
      if (
        !isZoneAllocated(level, x, z) ||
        isMapBlocked(x, z, level) ||
        isFlagged(x, z, level, CollisionFlag.BLOCK_NPC_AND_PLAYERS)
      )
        throw Error('Destination is blocked or outside the loaded map.')
      p.stopAction()
      p.clearWaypoints()
      p.teleJump(x, z, level)
      return { message: 'Teleported to ' + [x, z, level].join(', ') }
    }
    if (c.kind === 'give') {
      const id = ObjType.getId(c.item)
      if (id < 0) throw Error('Unknown item in this build.')
      const inv = InvType.INV
      if (inv < 0 || InvType.get(inv).scope === InvType.SCOPE_SHARED)
        throw Error('Missing private inventory.')
      // Test the actual inventory rules on a copy before executing a single add on the live player.
      const bag = p.getInventory(inv)
      const trial = new Inventory(inv, bag.capacity, bag.stackType)
      bag.items.forEach((item, i) => {
        if (item) trial.set(i, { ...item })
      })
      if (trial.add(id, c.count) !== c.count) throw Error('Insufficient inventory space. Nothing added.')
      p.invAdd(inv, id, c.count)
      return { message: '+' + c.count + ' ' + c.item + ' · ' + p.invTotal(inv, id) + ' in inventory' }
    }
    if (c.kind === 'heal') {
      if (!p.levels[3]) throw Error('Wait for the player to respawn.')
      // Use the same bounded heal, hero point reset and stat notification as stat_heal.
      runner.HANDLERS[ScriptOpcode.STAT_HEAL]({ activePlayer: p, popInts: () => [3, 0, 100] })
      return { message: 'Health · ' + p.levels[3] + ' / ' + p.baseLevels[3] }
    }
    throw Error('Unsupported test action.')
  }
  const pending = []
  port.on('message', (msg) => {
    if (!Number.isSafeInteger(msg?.id) || !msg.command) return
    if (pending.length >= 16) send({ id: msg.id, error: 'World busy.' })
    else pending.push(msg)
  })
  const processWorld = world.processWorld
  world.processWorld = function () {
    for (const { id, command } of pending.splice(0)) {
      try {
        send({ id, reply: execute(command) })
      } catch (e) {
        send({ id, error: e.message })
      }
    }
    processWorld.call(this)
  }
}
