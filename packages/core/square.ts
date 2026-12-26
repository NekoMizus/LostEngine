import type { Catalog } from '../formats/definitions.ts'
import { emptyTile } from '../formats/map.ts'
import type { SquareOptions } from './api.ts'
import { assetId } from './island.ts'

export function squareTile(catalog: Catalog, preset: SquareOptions['preset']) {
  const u = assetId(catalog, 'flo', 'grassland') + 1
  if (u > 174) throw Error('Grassland ID exceeds the underlay limit.')
  const grass = { ...emptyTile, h: 1, u }
  if (preset === 'grass') return grass
  if (preset !== 'ocean') throw Error('Unknown terrain preset.')
  const o = assetId(catalog, 'flo', 'water') + 1
  if (o > 255) throw Error('Water ID exceeds the overlay limit.')
  return { ...grass, o, flags: 1 }
}

export function squareNameFor(x: number, z: number, max: number) {
  if (![x, z].every((n) => Number.isInteger(n) && n >= 0 && n <= max))
    throw Error('Enter whole square coordinates from 0 to ' + max + '.')
  return 'm' + x + '_' + z
}
