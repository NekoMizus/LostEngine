import { parameterType } from '../formats/combat.ts'
import { handlerLinks, npcNumberError } from '../formats/npc.ts'
import { quote } from '../formats/dialogue.ts'
import type { Patch } from './api.ts'
import { bossBase, bossConflict, bossError, bossParam, type Boss } from './boss.ts'
import { bossAssets } from './boss-assets.ts'
import { allocate, designSources } from './design.ts'
import { gameSymbol } from './gameplay.ts'
import type { Workspace } from './project.ts'

export function prepareBoss(ws: Workspace, g: Boss) {
  const error = bossError(g)
  if (error) throw Error(error)
  const { root } = ws,
    symbol = gameSymbol(g),
    phase = symbol + '_phase'
  const script = ws.prepareScript({ folder: 'scripts/general/scripts', filename: symbol, template: 'blank' })
  const sources = designSources(
    root,
    ['npc', 'obj', 'seq', 'spotanim', 'param'],
    symbol,
    [phase],
    [symbol + '_check', symbol + '_shot'],
  )
  const { definition, handler, handlers, constant, inputs, config } = sources
  const base = definition('npc', g.base)
  const conflict = handlers.find((h) => bossConflict(base, h))
  if (conflict)
    throw Error('Conflicting [' + conflict.trigger + ',' + conflict.target + '] in ' + conflict.file)
  if (!bossBase(base)) throw Error('Choose an attackable NPC with models and no timer.')
  const spawn = handler('ai_spawn', '_')
  const death = handlerLinks(handlers, 'ai_queue3', base.symbol, base.fields.category)
  if (death.length !== 1) throw Error('Expected one inherited NPC death handler.')
  handler('ai_queue3', death[0].target)
  handler('opnpc2', '_')
  handler('apnpc2', '_')
  if (death[0].target === '_') handler('proc', 'npc_default_death')
  for (const name of [
    'npc_default_retaliate',
    'npc_default_retaliate_ap',
    'npc_default_damage',
    'npc_default_attack',
    'npc_meleeattack',
    'npc_poison_timer',
    'npc_player_hit_roll',
    'npc_ranged_maxhit',
    'npc_check_notcombat',
    'npc_check_notcombat_self',
    'playerhit_n_ranged',
    'npc_poison_player',
    'player_projectile',
    'npc_death',
  ])
    handler('proc', name)
  for (const name of ['npc_action_delay', 'npc_attacking_uid', 'npc_aggressive_player', 'npc_poison'])
    definition('varn', name)
  for (const name of ['death', 'com_defendanim']) definition('varp', name)
  for (const name of ['true', g.style + '_style', 'ranged_style']) constant(name)

  const patches: Patch[] = []
  const id = allocate(root, 'npc', [symbol], patches)
  inputs.delete('pack/npc.pack') // This input is a patch, verified as a replacement.
  const assets = bossAssets(root, sources)
  const rows = [
    '[' + symbol + ']',
    'name=' + g.name,
    'op2=Attack',
    'hitpoints=' + g.hp,
    'ranged=' + g.ranged,
    'respawnrate=' + g.respawn,
    'attackrange=' + g.range,
    'wanderrange=0',
    'maxrange=10',
    'defaultmode=none',
  ]
  for (const [field, raw] of Object.entries(base.fields)) {
    if (
      !/^(?:category|size|model\d*|head\d+|resize[hv]|recol\d+[sd]|walkanim|readyanim|attack|defence|strength|magic|vislevel)$/.test(
        field,
      )
    )
      continue
    const value = raw.split('\n').at(-1)!
    const issue = npcNumberError(field, value)
    if (issue) throw Error(issue)
    if (/^(model|head)/.test(field)) assets.model(value)
    if (field === 'walkanim' || field === 'readyanim') value.split(',').forEach(assets.sequence)
    rows.push(field + '=' + value)
  }

  // Copy combat properties only. Do not copy a retreat, hunt, quest or shop
  // behavior onto the dedicated variant.
  const overrides: Record<string, string> = {
    attackrate: String(g.meleeTicks),
    damagetype: '^' + g.style + '_style',
    attack_anim: g.strike,
    rangeattack_anim: g.shoot,
    proj_launch: g.projectile + '_launch',
    proj_travel: g.projectile + '_travel',
    rangeattack_sound: g.projectile === 'crossbowbolt' ? 'crossbow' : 'shortbow',
  }
  let drop = 'none'
  const inherited = [
    'attackbonus',
    'strengthbonus',
    'rangeattack',
    'rangebonus',
    'stabdefence',
    'slashdefence',
    'crushdefence',
    'rangedefence',
    'magicdefence',
    'combat_xp_multiplier',
    'poison_severity',
    'npc_forcemulti',
    'defend_anim',
    'death_anim',
    'attack_sound',
    'defend_sound',
    'death_sound',
    'death_drop',
  ]
  for (const key of [...Object.keys(overrides), ...inherited]) {
    const { type, default: fallback } = definition('param', key).fields
    const value = overrides[key] ?? bossParam(base, key)
    let resolved = value ?? fallback
    if (resolved?.startsWith('^')) resolved = constant(resolved.slice(1))
    const expected = key.startsWith('proj_')
      ? 'spotanim'
      : key === 'death_drop'
        ? 'namedobj'
        : parameterType(key)
    if (type !== expected) throw Error('Expected ' + expected + ' parameter ' + key)
    if (resolved !== undefined && resolved !== 'null') {
      if (type === 'seq') assets.sequence(resolved)
      else if (type === 'synth') assets.sound(resolved)
      else if (type === 'spotanim') assets.projectile(resolved)
      else if (type === 'namedobj') {
        const item = definition('obj', resolved)
        drop = item.symbol + ' · #' + item.id
      } else if (!/^-?\d+$/.test(resolved) || +resolved < -2147483648 || +resolved > 2147483647)
        throw Error('Invalid combat value ' + key)
    }
    if (value !== undefined) rows.push('param=' + key + ',' + value)
  }
  config(patches, 'npc', rows.join('\n') + '\n')
  config(patches, 'varn', '[' + phase + ']\ntype=int\n')
  patches.push({ ...script, after: bossScript(g, symbol, phase) })
  const links = [
    base.symbol + ' (' + base.file + ' · line ' + base.line + ') → ' + symbol + ' · NPC #' + id,
    '%' + phase + ' · per NPC · compiler assigned · resets to 0 on respawn',
    'Spawn · ' + spawn.file + ' · line ' + spawn.line,
    'Death and drops · [ai_queue3,' + death[0].target + '] · ' + death[0].file + ' · line ' + death[0].line,
    'Configured death drop · ' + drop,
    'Projectile · ' + overrides.proj_launch + ', ' + overrides.proj_travel,
    ...assets.resolveFrames(),
  ]
  return { file: script.file, patches, links, warnings: [], inputs }
}

function bossScript(g: Boss, name: string, phase: string) {
  return `// %${phase} is an integer varn, zeroed for each spawn.
// Keep the inherited spawn, death, hero and drop handlers.
[ai_queue2,${name}]
~npc_default_damage(last_int);
~${name}_check;

[ai_timer,${name}]
~npc_poison_timer;
~${name}_check;

[proc,${name}_check]
if (%${phase} ! 0 | npc_stat(hitpoints) <= 0) return;
if (calc(npc_stat(hitpoints) * 100) >= calc(npc_basestat(hitpoints) * ${g.threshold})) return;
%${phase} = 1;
npc_say(${quote(g.message)});
if (npc_getmode = opplayer2 & finduid(%npc_attacking_uid) = true) {
    npc_setmode(applayer2);
}

[ai_queue1,${name}]
if (npc_stat(hitpoints) <= 0) return;
def_int $earliest = %npc_action_delay;
if (%${phase} = 0) {
    ~npc_default_retaliate;
} else {
    ~npc_default_retaliate_ap;
}
%npc_action_delay = max($earliest, %npc_action_delay);

[ai_opplayer2,${name}]
if (npc_stat(hitpoints) <= 0) return;
if (%${phase} = 0) {
    ~npc_default_attack;
    return;
}
npc_setmode(applayer2);
~${name}_shot;

[ai_applayer2,${name}]
if (npc_stat(hitpoints) <= 0) return;
if (%${phase} = 0) {
    npc_setmode(opplayer2);
    return;
}
~${name}_shot;

[proc,${name}_shot]
if (%death = ^true) {
    npc_setmode(null);
    return;
}
if (%npc_action_delay > map_clock) return;
if (~npc_check_notcombat = false) {
    npc_setmode(null);
    return;
}
if (~npc_check_notcombat_self = false) return;
npc_anim(npc_param(rangeattack_anim), 0);
sound_synth(npc_param(rangeattack_sound), 1, 0);
spotanim_npc(npc_param(proj_launch), 96, 0);
%npc_action_delay = add(map_clock, ${g.rangedTicks});
def_int $duration = ~player_projectile(npc_coord, coord, uid, npc_param(proj_travel), 40, 36, 32, 15, 0, 11, 5);
if (~npc_player_hit_roll(^ranged_style) = true) {
    ~playerhit_n_ranged(true, randominc(~npc_ranged_maxhit), $duration, ${g.rangedTicks});
    ~npc_poison_player;
    return;
}
~playerhit_n_ranged(true, 0, $duration, ${g.rangedTicks});
`
}
