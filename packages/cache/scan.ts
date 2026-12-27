import { setImmediate } from 'node:timers/promises'
import { checkProfile, ContainerFailure, type DiskCache } from './disk.ts'
import type { Js5Profile } from './definitions.ts'

export type CacheIssue = {
  archive: number
  group?: number
  file?: number
  status: 'unsupported' | 'damaged'
  opcode?: number
  offset?: number
  error: string
  preview: string
  previewOffset?: number
}
export type Coverage = {
  archive: number
  groups: number
  total: number
  decoded: number
  unsupported: number
  damaged: number
  unsupportedContainers: number
  damagedContainers: number
  issues: CacheIssue[]
}
export type ScanResult = { cancelled: boolean; archives: Coverage[] }
export type ScanProgress = Pick<
  Coverage,
  'archive' | 'groups' | 'total' | 'decoded' | 'unsupported' | 'damaged'
>
export async function scanCache(
  cache: DiskCache,
  archives: number[],
  profile: Js5Profile = '500',
  signal?: AbortSignal,
  progress?: (p: ScanProgress) => void,
): Promise<ScanResult> {
  if (cache.info.revision !== 500) throw Error('Select a JS5 cache first')
  checkProfile(profile)
  if (
    !Array.isArray(archives) ||
    !archives.length ||
    archives.length > 255 ||
    archives.some((a) => !cache.info.archives.includes(a))
  )
    throw Error('Select known JS5 archives')
  const result: ScanResult = { cancelled: false, archives: [] }
  let last = 0
  for (const archive of new Set(archives)) {
    if (signal?.aborted) break
    const row: Coverage = {
      archive,
      groups: 0,
      total: 0,
      decoded: 0,
      unsupported: 0,
      damaged: 0,
      unsupportedContainers: 0,
      damagedContainers: 0,
      issues: [],
    }
    result.archives.push(row)
    // Keep samples for each kind of failure, including containers after a long run of bad records.
    const samples = { unsupported: 0, damaged: 0, unsupportedContainers: 0, damagedContainers: 0 }
    const seen = new Set<string>()
    function keep(kind: keyof typeof samples, reason: string) {
      const key = kind + ' ' + reason
      if (samples[kind] >= 32 || (samples[kind] >= 8 && seen.has(key))) return false
      samples[kind]++
      seen.add(key)
      return true
    }
    function container(error: unknown, group?: number) {
      const e = error instanceof ContainerFailure ? error : new ContainerFailure(error)
      const key = e.status === 'unsupported' ? 'unsupportedContainers' : 'damagedContainers'
      row[key]++
      if (keep(key, e.message))
        row.issues.push({ archive, group, status: e.status, error: e.message, preview: e.preview })
    }
    async function checkpoint() {
      const { groups, total, decoded, unsupported, damaged } = row
      progress?.({ archive, groups, total, decoded, unsupported, damaged })
      last = Date.now()
      await setImmediate()
    }
    let index, groups, reference
    try {
      index = cache.index(archive)
      groups = cache.groups(archive, index)
      row.total = groups.length
      if (!groups.length) continue
      reference = cache.reference(archive)
    } catch (error) {
      container(error)
      continue
    }
    await checkpoint()
    for (const { id } of groups) {
      if (signal?.aborted) break
      try {
        let i = 0
        for (const file of cache.records(archive, id, profile, index, reference)) {
          const status = file.status ?? 'decoded'
          row[status]++
          if (status !== 'decoded' && keep(status, String(file.opcode ?? file.error))) {
            row.issues.push({
              archive,
              group: id,
              file: file.id,
              status,
              opcode: file.opcode,
              offset: file.offset,
              error: file.error!,
              preview: file.preview,
              previewOffset: file.previewOffset,
            })
          }
          // Yield to the worker's cancel message even inside a single large configuration group.
          if (++i % 128 === 0 && Date.now() - last >= 40) await checkpoint()
          if (signal?.aborted) break
        }
      } catch (error) {
        if (!(error instanceof ContainerFailure)) throw error
        container(error, id)
      }
      if (signal?.aborted) break
      row.groups++
      if (Date.now() - last >= 40) await checkpoint()
    }
  }
  result.cancelled = !!signal?.aborted
  return result
}
