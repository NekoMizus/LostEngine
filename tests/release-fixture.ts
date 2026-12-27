import fs from 'node:fs'
import path from 'node:path'

// The operator owns the staged directories. Give the test owner write access
// again before removing its private fixture.
export function unlockTestReleases(folder: string) {
  if (!fs.existsSync(folder)) return
  for (const entry of fs.readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isDirectory()) fs.chmodSync(path.join(entry.parentPath, entry.name), 0o700)
  }
}
