import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { openPromise } from 'yauzl'
import { check } from './checks.ts'
import type { DiskCache } from './disk.ts'
import type { Js5Profile } from './definitions.ts'

// Only extract flat disk-cache members into our own private staging directory.
// Never use a ZIP-supplied directory or link as a filesystem path.
export async function extractCache(file: string, folder: string, signal?: AbortSignal) {
  check(fs.lstatSync(file).isFile(), 'Choose a regular ZIP file.')
  const zip = await openPromise(file, { autoClose: false, strictFileNames: true })
  let directory: string | undefined
  let size = 0
  const names = new Set<string>()
  try {
    check(zip.entryCount <= 2048, 'Too many entries in cache ZIP.')
    for await (const entry of zip.eachEntry()) {
      signal?.throwIfAborted()
      const match = /^((?:[\w.-]+\/)*)?(main_file_cache\.(?:dat2?|idx(?:0|[1-9]\d{0,2})))$/.exec(
        entry.fileName,
      )
      if (!match) continue
      const prefix = match[1] ?? '',
        name = match[2]
      directory ??= prefix
      check(directory === prefix && !names.has(name), 'Multiple cache roots or duplicate ZIP member.')
      names.add(name)
      check(
        !entry.isEncrypted() && entry.externalFileAttributes >>> 28 !== 10,
        'Linked or encrypted ZIP member.',
      )
      const max = name.includes('.idx') ? 16 * 1024 ** 2 : 1536 * 1024 ** 2
      size += entry.uncompressedSize
      check(entry.uncompressedSize <= max && size <= 2 * 1024 ** 3, 'Cache ZIP exceeds the size limit.')
      const stream = await zip.openReadStreamPromise(entry)
      let crc = 0
      stream.on('data', (bytes: Buffer) => {
        crc = crc32(bytes, crc)
      })
      await pipeline(stream, fs.createWriteStream(path.join(folder, name), { flags: 'wx', mode: 0o600 }), {
        signal,
      })
      check(crc === entry.crc32, 'ZIP checksum mismatch: ' + name)
    }
    check(
      names.has('main_file_cache.dat') !== names.has('main_file_cache.dat2'),
      'Expected a single .dat or .dat2 cache.',
    )
  } finally {
    zip.close()
  }
}

export function cacheFolder(root: string) {
  const hasData = (dir: string) =>
    ['dat', 'dat2'].some((ext) => fs.existsSync(path.join(dir, 'main_file_cache.' + ext)))
  const nested = path.join(root, 'cache')
  if (!hasData(root) && hasData(nested)) {
    check(fs.realpathSync(nested) === nested, 'Linked cache directory.')
    return nested
  }
  return root
}

// SHA-256 of archive 2 files in reference order. Filenames are only hints.
const known = new Map<string, Js5Profile>([
  ['844faf8516a67025b0429940980e36fd89cdb2e54bb813f7f2525f69c36e8ff9', '468'],
  ['9a282045c0c117f2ac9c52debe4500881d7308fb9713b783cfbd21734c37d9f5', '681'],
  ['f0e92cb819c6c9a528a160a0cd7c79325c28a94e3e56633cca745411c47d7658', 'os217'],
])
export function identifyCache(
  cache: DiskCache,
  file: string,
): { profile: Js5Profile | 'unknown'; verified: boolean } {
  try {
    const index = cache.index(2),
      refs = cache.reference(2)
    const hash = createHash('sha256')
    let size = 0
    for (const id of refs.keys()) {
      for (const bytes of cache.payloads(2, id, index, refs).files) {
        size += bytes.length
        if (size > 64 * 1024 ** 2) throw Error('Unknown configuration archive')
        hash.update(bytes)
      }
    }
    const profile = known.get(hash.digest('hex'))
    if (profile) return { profile, verified: true }
  } catch {
    // A missing config archive does not prevent browsing models, images, etc.
  }
  const name = path.basename(file)
  const profile = /oldschool.*-b217\b|^os217$/i.test(name)
    ? 'os217'
    : /(?:^|\bb)468\b/.test(name)
      ? '468'
      : /(?:^|\bb)681\b/.test(name)
        ? '681'
        : /(?:^|\bb)500\b/.test(name)
          ? '500'
          : 'unknown'
  return { profile, verified: false }
}
