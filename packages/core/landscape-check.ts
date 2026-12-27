import { maskComments } from '../formats/dialogue.ts'
import { key, readMap, squareName, type Point } from '../formats/map.ts'
import { mapNames } from '../packer/build.ts'
import { readText, walk } from './files.ts'

// Check the saved sources again in the private build after applying any draft.
// The editor's start label does not change the Engine's new-player constructor.
export function playerStart(source: string) {
  const match = /constructor\([^)]*\)\s*\{\s*super\(\s*([0-3])\s*,\s*(\d+)\s*,\s*(\d+)\s*,/.exec(source)
  if (match) return { level: +match[1], x: +match[2], z: +match[3] }
}

export function landscapeIssues(root: string, maps = mapNames(root), player?: Point) {
  const issues: string[] = []
  const missing = new Map<string, string>()
  const available = new Set(maps)
  let login = false,
    respawn = false
  function destination(label: string, x: number, z: number, level: number) {
    const name = squareName(x, z)
    const place = label + ' · ' + name + ' (' + x + ', ' + z + ', plane ' + level + ')'
    if (!available.has(name)) issues.push(place + ' is outside the landscape.')
    else {
      const ground = readMap(readText(root, 'maps/' + name + '.jm2')).land.get(
        key({ x: x & 63, z: z & 63, level }),
      )
      if (!ground || ground.flags & 1) issues.push(place + ' needs a walkable tile.')
    }
  }
  if (player) destination('New player login', player.x, player.z, player.level)
  else issues.push('New player login could not be verified in the local 289 runtime.')
  for (const file of walk(root, 'scripts')) {
    if (!/\.(rs2|constant)$/.test(file)) continue
    const source = maskComments(readText(root, file))
    if (source === undefined) {
      issues.push('Could not check destinations in ' + file + '.')
      continue
    }
    let handler = ''
    for (const [line, row] of source.split('\n').entries()) {
      const code = row.replace(/"(?:\\.|[^"\\])*"/g, '')
      const header = /^\s*\[\s*(\w+)\s*,\s*([^\]]+)\]/.exec(code)
      if (header) {
        handler = header[1] === 'login' ? 'Login' : header[2].trim() === 'player_death' ? 'Respawn' : ''
        if (handler === 'Login') login = true
      }
      const location = file + ' line ' + (line + 1)
      if (handler) {
        for (const call of code.matchAll(/\bp_teleport\s*\(/g)) {
          const arg = code.slice(call.index + call[0].length)
          const literal = /^\s*(?:map_findsquare\s*\(\s*)?([0-3])_(\d+)_(\d+)_(\d+)_(\d+)\s*[,)]/.exec(arg)
          if (!literal) {
            issues.push(handler + ' in ' + location + ' has an unresolved teleport destination.')
            continue
          }
          const [, plane, mx, mz, dx, dz] = literal
          destination(handler + ' in ' + location, +mx * 64 + +dx, +mz * 64 + +dz, +plane)
          if (handler === 'Respawn') respawn = true
        }
      }
      for (const [, plane, mx, mz, dx, dz] of code.matchAll(/\b([0-3])_(\d+)_(\d+)_(\d+)_(\d+)\b/g)) {
        const x = Number(mx) * 64 + Number(dx),
          z = Number(mz) * 64 + Number(dz)
        const name = squareName(x, z)
        if (+dx > 63 || +dz > 63) issues.push('Invalid plane ' + plane + ' coordinate in ' + location + '.')
        if (!available.has(name) && !missing.has(name)) missing.set(name, location)
      }
    }
  }
  if (!login) issues.push('Could not verify the login handler.')
  if (!respawn) issues.push('Could not verify a player_death respawn destination.')
  if (missing.size) {
    issues.push(
      'Retained scripts reference ' + missing.size + ' missing squares. Migrate gameplay before Play.',
    )
    for (const [name, source] of missing) issues.push(name + ' · ' + source)
  }
  return issues
}
