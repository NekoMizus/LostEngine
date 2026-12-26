import { readMap, type Square, type Ids } from '../formats/map.ts'
import { packMap } from '../packer/maps.ts'
export interface MapCodec {
  maxSquare: number
  parse(source: string, ids?: Ids): Square
  encode(data: Square): ReturnType<typeof packMap>
}
export interface RevisionProfile {
  revision: number
  cache: 'legacy' | 'JS5'
  source?: string
  maps?: MapCodec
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
}))
export function mapCodec(revision: number) {
  const codec = sourceProfiles.find((p) => p.revision === revision)?.maps
  if (!codec) throw Error('Map editing is unsupported for revision ' + revision)
  return codec
}
