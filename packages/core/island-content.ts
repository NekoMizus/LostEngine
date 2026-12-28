import { key, modify, origin, type MapChange, type Point, type Square } from '../formats/map.ts'
import { record } from '../formats/records.ts'
import { maxDefinitionId } from '../revisions/index.ts'
import type { Desktop, Patch, Project } from './api.ts'
import { assetId, boat, islandTerrain, landing, pilot, point, type Island } from './island.ts'

export const port = 'm47_50'
export const seaman = point(19, 10)
const arrival = point(19, 11)
const routeFile = 'scripts/areas/area_port_sarim/scripts/sailors.rs2'
const templates = {
  saltfish: '0_48_50_saltfish',
  freshfish: '0_50_50_freshfish',
  ferry: 'seaman_lorris',
}
type Role = keyof typeof templates
export const symbols = {
  saltfish: 'island_saltfish',
  freshfish: 'island_freshfish',
  ferry: 'island_ferryman',
}

function route(map: string, name: string) {
  const to = (where: string, p: Point) => '0_' + where.slice(1) + '_' + p.x + '_' + p.z
  return `[opnpc1,${symbols.ferry}]
if (npc_coord = ${to(port, seaman)}) {
    if (map_members = ^false) {
        mes("The island ferry only runs on members' worlds.");
        return;
    }
    mes("You take the ferry to ${name}.");
    p_teleport(${to(map, landing)});
} else {
    mes("You take the ferry back to Port Sarim.");
    p_teleport(${to(port, arrival)});
}`
}

function append(text: string, body: string) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  return text + (text.endsWith('\n') ? '' : nl) + nl + body.replaceAll('\n', nl) + nl
}

// Keep all of the original model, animation, equipment and interaction fields.
// Strip the regional movement hook and never give the pilot the Karamja sailor category.
export function stationary(text: string, line: number, role: Role, destination = 'Codexia') {
  const template = record(text, line)
  if (template?.symbol !== templates[role]) throw Error('The NPC template changed. Reload the project.')
  const fields = template.fields
    .filter((f) => {
      if (['timer', 'wanderrange', 'moverestrict', 'defaultmode'].includes(f.name)) return false
      if (role === 'ferry') return !['name', 'desc', 'category', 'op1'].includes(f.name)
      return !(f.name === 'param' && f.value.startsWith('fishing_movement_enum,'))
    })
    .map((f) => f.name + '=' + f.value)
  if (role === 'ferry')
    fields.push(
      'name=Island Ferryman',
      'desc=Free crossings between Port Sarim and ' + destination + '.',
      'op1=Travel',
    )
  else if (!fields.includes('category=' + role)) throw Error('Missing fishing category for ' + role)
  return [
    '[' + symbols[role] + ']',
    ...fields,
    'wanderrange=0',
    'moverestrict=nomove',
    'defaultmode=none',
  ].join('\n')
}

function spawn(at: Point, id: number): MapChange {
  return { kind: 'spawn', type: 'NPC', at, id, count: 1 }
}

export async function prepareIsland(
  api: Pick<Desktop, 'source' | 'region'>,
  project: Project,
  map: string,
  square: Square,
  island: Island,
  name = 'Codexia',
) {
  const { catalog } = project
  const terrain = islandTerrain(square, catalog, island)
  const related: Patch[] = []
  if (!/^[A-Za-z][A-Za-z0-9 -]{0,23}$/.test(name))
    throw Error('Choose a short island name using letters, numbers, spaces or hyphens.')
  const file = 'maps/labels.txt'
  const labels = await api.source(file)
  const center = origin(map)
  if (labels.split(/\r?\n/).some((row) => row.split(',')[0].toLowerCase() === '=' + name.toLowerCase()))
    throw Error('That island name already exists.')
  const nl = labels.includes('\r\n') ? '\r\n' : '\n'
  const label = [name, center.x + 32, center.z + 32, 1].join(',')
  related.push({
    file,
    before: labels,
    after: labels + (labels.endsWith('\n') ? '' : nl) + '=' + label + nl,
  })
  let next = project.nextIds.npc
  const max = maxDefinitionId('npc')
  const ids = new Map<Role, number>()
  async function npc(role: Role) {
    const symbol = symbols[role]
    const existing = catalog.npc?.find((d) => d.symbol === symbol)
    if (existing) {
      const f = existing.fields
      if (
        existing.id < 0 ||
        f.timer ||
        f.moverestrict !== 'nomove' ||
        f.param?.includes('fishing_movement_enum') ||
        (role === 'ferry'
          ? f.op1 !== 'Travel' || f.category
          : f.category !== role || f.op1 !== (role === 'saltfish' ? 'Net' : 'Lure') || f.op3 !== 'Bait')
      )
        throw Error('Incompatible NPC definition for ' + symbol)
      return existing.id
    }
    if (next > max) throw Error('This island needs more NPC IDs. The maximum ID is ' + max + '.')
    const template = catalog.npc?.find((d) => d.symbol === templates[role])
    if (!template) throw Error('Missing NPC template ' + templates[role])
    const { file, line } = template
    const before = related.findLast((p) => p.file === file)?.after ?? (await api.source(file))
    const after = append(before, stationary(before, line, role, name))
    const id = next++
    related.push({ file, before, after, allocate: { symbol, id } })
    return id
  }
  const spawns: MapChange[] = []
  for (const { fish, ...at } of island.spots) {
    if (!ids.has(fish)) ids.set(fish, await npc(fish))
    spawns.push(spawn(at, ids.get(fish)!))
  }
  let text = modify(square.source, terrain)
  if (island.ferry) {
    const rowboat = assetId(catalog, 'loc', 'rowboat')
    const dock = (await api.region(port))[port]
    if (
      !dock.locs.some((l) => l.id === rowboat && l.level === 0 && l.x === 22 && l.z === 8) ||
      [seaman, arrival].some(
        (p) =>
          !((dock.land.get(key({ ...p, level: 1 }))?.flags ?? 0) & 2) ||
          dock.npcs.has(key(p)) ||
          dock.locs.some((l) => l.x === p.x && l.z === p.z),
      )
    )
      throw Error('Port Sarim ferry berth unavailable. Check the southern pier or disable the ferry.')
    const before = await api.source(routeFile)
    if (
      before.includes('[opnpc1,' + symbols.ferry + ']') ||
      catalog.npc.some((d) => d.symbol === symbols.ferry)
    )
      throw Error('An island ferry is already installed. Disable the ferry to generate another island.')
    const id = await npc('ferry')
    related.push(
      { file: routeFile, before, after: append(before, route(map, name)) },
      { file: 'maps/' + port + '.jm2', before: dock.source, after: modify(dock.source, spawn(seaman, id)) },
    )
    text = modify(text, { kind: 'loc', after: { ...boat, id: rowboat, shape: 10, angle: 0, line: 0 } })
    spawns.push(spawn(pilot, id))
  }
  return { text: modify(text, spawns), related }
}
