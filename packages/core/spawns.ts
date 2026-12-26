import { key, origin, squareName, type Point, type SpawnRow, type Square } from '../formats/map.ts'
import type { Project, Region } from './api.ts'
import { walkableBank } from './sculpt.ts'

export type SpawnTarget = { map: string; square: Square; row: SpawnRow }
export type SpawnFields = Point & { id: number; count: number }
export type SpawnDraft = SpawnTarget & { fields: SpawnFields }

export function spawnPoint({ map, row }: SpawnTarget): Point {
  const o = origin(map)
  return { x: o.x + row.x, z: o.z + row.z, level: row.level }
}

// Positions here are world coordinates. Only convert to JM2 coordinates after checking ownership.
export function projectSpawn(
  project: Project,
  region: Region,
  map: string,
  type: SpawnRow['type'],
  fields: SpawnFields,
  pending?: string,
  before?: SpawnRow,
) {
  const { x, z, level, id, count } = fields
  const kind = type === 'NPC' ? 'npc' : 'obj'
  const asset = project.catalog[kind]?.find((d) => d.kind === kind && d.id === id)
  const names: string[] = []
  const point =
    [x, z, level].every(Number.isSafeInteger) && level >= 0 && level <= 3 ? { x, z, level } : undefined
  const o = origin(map)
  const at = { x: x - o.x, z: z - o.z, level }
  const changed =
    !before ||
    before.id !== id ||
    before.count !== count ||
    before.x !== at.x ||
    before.z !== at.z ||
    before.level !== level
  function validate() {
    if (!point || squareName(x, z) !== map) return 'Choose whole coordinates in ' + map + ' on plane 0–3.'
    if (!Number.isInteger(id) || id < 0 || id > 65535 || (!asset && !(type === 'NPC' && pending)))
      return type === 'NPC' ? 'Choose a valid NPC.' : 'Choose a valid item.'
    if (type === 'OBJ' && !(count === 0 && before?.count === 0)) {
      if (!Number.isInteger(count) || count < 1 || count > 255)
        return 'Quantity must be a whole number from 1 to 255.'
    }
    const k = key(at)
    const square = region[map]
    const entries = (type === 'NPC' ? square.npcs : square.objects).get(k)
    if ((!before || key(before) !== k) && entries?.length === 255)
      return 'This tile already has 255 ' + (type === 'NPC' ? 'NPCs.' : 'ground items.')
    if (changed && type === 'NPC' && (pending ?? asset?.name) === 'Fishing spot') {
      const water = project.catalog.flo?.find((d) => d.symbol === 'water' && d.id >= 0)
      if (!water || square.land.get(k)?.o !== water.id + 1) return 'Place a fishing spot on water.'
      for (const [bx, bz] of [
        [x - 1, z],
        [x + 1, z],
        [x, z - 1],
        [x, z + 1],
      ]) {
        const owner = squareName(bx, bz)
        if (owner !== map && !project.maps.includes(owner)) continue
        if (owner !== map) names.push(owner)
        if (walkableBank(region[owner]?.land.get(key({ x: bx & 63, z: bz & 63, level })), water.id + 1))
          return ''
      }
      return names.some((name) => !region[name])
        ? 'Waiting for neighboring banks in ' + names.join(', ')
        : 'Keep a walkable bank beside the fishing spot.'
    }
    return ''
  }
  return { point, at, asset, changed, error: validate(), names }
}
