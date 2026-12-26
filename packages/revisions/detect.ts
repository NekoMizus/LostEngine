import path from 'node:path'
import fs from 'node:fs'
import { crc32 } from 'node:zlib'
import { readText } from '../core/files.ts'
import { sourceProfiles } from './index.ts'
// Fingerprints of the local upstream model ID lists (LF-normalized). Custom projects can override.
const known = new Map([
  [3560864034, 225],
  [3701624393, 244],
  [2805818000, 245.2],
  [940000300, 254],
  [1536665371, 274],
  [2241914502, 289],
  [1349622744, 291],
])
export function detect(root: string, override?: number) {
  if (override !== undefined) {
    if (!sourceProfiles.some((p) => p.revision === override)) throw Error('Unsupported source profile')
    return override
  }
  if (fs.existsSync(path.join(root, '.git/HEAD'))) {
    const branch = readText(root, '.git/HEAD').trim().split('/').at(-1)
    if (sourceProfiles.some((p) => String(p.revision) === branch)) return Number(branch)
  }
  const signature = crc32(readText(root, 'pack/model.pack').replaceAll('\r', ''))
  return known.get(signature) ?? (fs.existsSync(path.join(root, 'pack/map.pack')) ? 289 : 225)
}
