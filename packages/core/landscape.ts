import { origin, type Point } from '../formats/map.ts'
import { squareNameFor } from './square.ts'

export type Landscape = {
  x: number
  z: number
  size: 1 | 3
  startX: number
  startZ: number
  terrain: 'grass' | 'ocean'
}

export type Template = {
  root: string
  revision: number
  maps: number
  bytes: number
  canCompile?: boolean
  canPlay?: boolean
  compileReason?: string
  playReason?: string
}
export type ProjectOptions = { name: string; landscape?: Landscape }

export function projectName(name: string) {
  if (
    typeof name !== 'string' ||
    !/^[\p{L}\p{N}_-][\p{L}\p{N} _.-]{0,79}$/u.test(name) ||
    /[. ]$/.test(name) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
  )
    throw Error('Choose a new folder name of up to 80 letters, digits, spaces, dots, underscores or hyphens.')
  return name
}

export function coveragePlan({ x, z, size, startX, startZ, terrain }: Landscape) {
  if (![1, 3].includes(size) || !['grass', 'ocean'].includes(terrain))
    throw Error('Invalid landscape preset.')
  squareNameFor(x, z, 255)
  const radius = (size - 1) / 2
  // The 289 client map index only covers these archive coordinates.
  if (x - radius < 0 || x + radius > 99 || z - radius < 0 || z + radius > 254)
    throw Error('Keep every square inside X 0–99 and Z 0–254.')
  const names: string[] = []
  for (let dz = radius; dz >= -radius; dz--)
    for (let dx = -radius; dx <= radius; dx++) names.push(squareNameFor(x + dx, z + dz, 255))
  const { x: west, z: south } = origin(names[(size - 1) * size])
  const east = west + 64 * size - 1,
    north = south + 64 * size - 1
  if (
    !Number.isInteger(startX) ||
    !Number.isInteger(startZ) ||
    startX < west + 3 ||
    startX > east - 3 ||
    startZ < south + 3 ||
    startZ > north - 3
  )
    throw Error(
      'Place the 7 × 7 clearing inside X ' + west + '–' + east + ' and Z ' + south + '–' + north + '.',
    )
  const start: Point = { x: startX, z: startZ, level: 0 }
  return { names, start, west, east, south, north }
}
