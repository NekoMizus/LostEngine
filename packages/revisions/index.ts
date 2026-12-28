import { readMap, type Square, type Ids } from '../formats/map.ts'
import { packMap } from '../packer/maps.ts'
export interface MapCodec {
  maxSquare: number
  parse(source: string, ids?: Ids): Square
  encode(data: Square): ReturnType<typeof packMap>
}
export interface RuntimeAdapter {
  revision: 289 | 291
  version: number
  directory: string
  compiler: string
  store: 'blob-v1'
  launcher: string
}
export const runtimes: RuntimeAdapter[] = [
  {
    revision: 289,
    version: 1,
    directory: '.',
    compiler: 'engine289.mjs',
    store: 'blob-v1',
    launcher: 'play.mjs',
  },
  {
    revision: 291,
    version: 1,
    directory: '291',
    compiler: 'engine291.mjs',
    store: 'blob-v1',
    launcher: 'play.mjs',
  },
]
export interface RevisionProfile {
  revision: number
  cache: 'legacy' | 'JS5'
  source?: string
  maps?: MapCodec
  runtime?: RuntimeAdapter
}
export const legacy: RevisionProfile = {
  revision: 289,
  cache: 'legacy',
  source: 'JM2',
  maps: { maxSquare: 255, parse: readMap, encode: packMap },
}
export const js5: RevisionProfile = { revision: 500, cache: 'JS5' }

// Source formats and container formats change independently.
export const sourceProfiles = [225, 244, 245.2, 254, 274, 289, 291].map((revision) => ({
  ...legacy,
  revision,
  runtime: runtimes.find((adapter) => adapter.revision === revision),
}))
export function runtimeAdapter(revision: number) {
  return sourceProfiles.find((p) => p.revision === revision)?.runtime
}
// All supported JM2 clients read the NPC type in 11 bits. JM2 itself supports wider IDs.
export function maxDefinitionId(kind: string) {
  return kind === 'npc' ? 2047 : 32766
}
export function mapCodec(revision: number) {
  const codec = sourceProfiles.find((p) => p.revision === revision)?.maps
  if (!codec) throw Error('Map editing is unsupported for revision ' + revision)
  return codec
}
