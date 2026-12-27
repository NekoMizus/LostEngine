import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { withStagedFile } from '../core/files.ts'
import { prepareZones, runtimeInventory } from './game.ts'
import { gameData, measure, regular, verifyGame, platform } from './inventory.ts'
import {
  directory,
  operatorConfig,
  readActive,
  releasePath,
  releaseName,
  separate,
  serviceLock,
  verifyRelease,
  manifestFor,
  runtimeId,
  type Active,
  type ReleaseManifest,
} from './managed.ts'

export type ReleaseFolders = { installation: string; operator: string; releases: string }
export type ReleaseAction =
  | { kind: 'inspect' | 'preview' }
  | { kind: 'select'; id: string }
  | { kind: 'stage' | 'activate' | 'rollback'; reviewId: string }
export type ReleaseStatus = Active & {
  reviewId: string
  running: boolean
  available: number
  staged: string[]
  members: boolean
  candidate?: {
    id: string
    staged: boolean
    bytes: number
    changes: { file: string; before?: number; after: number }[]
    unchanged: number
  }
}
type Environment = ReleaseFolders & { dist: string; excluded: string[] }
export type Probe = (root: string, operator: string) => Promise<void>

export function readiness(dist: string, temporary: string, signal?: AbortSignal): Probe {
  return async (root, operator) => {
    signal?.throwIfAborted()
    const work = fs.mkdtempSync(path.join(temporary, 'readiness-'))
    try {
      await new Promise<void>((resolve, reject) => {
        const child = execFile(
          process.execPath,
          [path.join(dist, 'check-world.mjs'), root, operator],
          {
            cwd: work,
            timeout: 60000,
            killSignal: 'SIGKILL',
            encoding: 'utf8',
            env: { ELECTRON_RUN_AS_NODE: '1', TMPDIR: work },
          },
          (error, stdout, stderr) => {
            signal?.removeEventListener('abort', cancel)
            if (error || !stdout.split(/\r?\n/).includes('READY 289'))
              reject(
                Error(
                  'Loopback readiness failed. ' +
                    (stderr || error?.message || 'No cache response.').slice(-500),
                ),
              )
            else resolve()
          },
        )
        const cancel = () => child.kill('SIGKILL')
        signal?.addEventListener('abort', cancel, { once: true })
      })
    } finally {
      fs.rmSync(work, { recursive: true, force: true })
    }
  }
}
function environment(env: Environment) {
  if (process.platform !== platform.os || process.arch !== platform.arch)
    throw Error('Managed releases require Linux x64.')
  const { installation, operator, releases, dist } = env
  for (const folder of [installation, operator, releases]) directory(folder)
  const config = operatorConfig(operator)
  const roots = [installation, operator, releases, config.players]
  separate(roots)
  for (const root of roots) for (const other of env.excluded) separate([root, other])
  // A picker grants read access only. Check the selected installation against
  // the trusted build without importing anything from the selected directory.
  const runtime = runtimeId(verifyGame(installation).files)
  const expected = runtimeInventory(dist).map((name) => ({
    ...measure(path.dirname(dist), name),
    file: name.replace(/^dist\//, ''),
  }))
  if (runtime !== runtimeId(expected))
    throw Error('Choose a matching 289 local game exported by this editor.')
  const active = readActive(releases)
  const current = active.active
    ? verifyRelease(releasePath(releases, active.active), runtime, active.active)
    : undefined
  const { bavail, bsize } = fs.statfsSync(releases)
  return { config, runtime, active, current, available: bavail * bsize }
}

export function previewRelease(env: Environment, source?: { build: string } | { id: string }) {
  const { runtime, active, config, current, available } = environment(env)
  const { releases } = env
  const staged = fs
    .readdirSync(releases, { withFileTypes: true })
    .flatMap((e) => {
      const match = e.isDirectory() && releaseName.exec(e.name)
      return match ? [match[1]] : []
    })
    .sort()
  const running = !!fs.lstatSync(path.join(releases, 'service.lock'), { throwIfNoEntry: false })
  const status: ReleaseStatus = {
    ...active,
    reviewId: randomUUID(),
    staged,
    running,
    available,
    members: config.members,
  }
  let candidate: ReleaseManifest | undefined
  if (source) {
    if ('build' in source) {
      prepareZones(source.build)
      candidate = manifestFor(
        runtime,
        gameData.map((file) => measure(source.build, file)),
      )
    } else candidate = verifyRelease(releasePath(releases, source.id), runtime, source.id)
    const changes = candidate.files.flatMap(({ file, bytes, sha256 }, i) => {
      const before = current?.files[i]
      return before?.sha256 === sha256 ? [] : [{ file, before: before?.bytes, after: bytes }]
    })
    status.candidate = {
      id: candidate.id,
      staged: 'id' in source,
      bytes: candidate.files.reduce((sum, f) => sum + f.bytes, 0),
      changes,
      unchanged: candidate.files.length - changes.length,
    }
  }
  return {
    status,
    env,
    config,
    runtime,
    candidate,
    build: source && 'build' in source ? source.build : undefined,
  }
}
export type ReleaseReview = ReturnType<typeof previewRelease>

function recheck(review: ReleaseReview) {
  const now = environment(review.env)
  const { status } = review
  if (
    now.active.active !== status.active ||
    now.active.previous !== status.previous ||
    now.runtime !== review.runtime ||
    JSON.stringify(now.config) !== JSON.stringify(review.config)
  )
    throw Error('Release selection changed. Review again.')
  return now
}

export async function stageRelease(review: ReleaseReview, probe: Probe) {
  const { candidate, build, env } = review
  if (!candidate || !build) throw Error('Review a new build first.')
  const { available } = recheck(review)
  if (available < review.status.candidate!.bytes + 1024 * 1024)
    throw Error('Insufficient free space for this release.')
  const target = releasePath(env.releases, candidate.id)
  if (fs.lstatSync(target, { throwIfNoEntry: false }))
    throw Error('This release already exists. Review the staged copy.')
  const sealed: string[] = []
  const stage = fs.mkdtempSync(path.join(env.releases, '.staging-'))
  try {
    for (const { file } of candidate.files) {
      const to = path.join(stage, file)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(regular(build, file), to, fs.constants.COPYFILE_EXCL)
      fs.chmodSync(to, 0o444)
    }
    fs.writeFileSync(path.join(stage, 'release.json'), JSON.stringify(candidate, null, 2) + '\n', {
      mode: 0o444,
      flag: 'wx',
    })
    verifyRelease(stage, review.runtime, candidate.id)
    await probe(stage, env.operator)
    recheck(review)
    verifyRelease(stage, review.runtime, candidate.id)
    if (fs.lstatSync(target, { throwIfNoEntry: false })) throw Error('Release already exists.')
    const folders = new Set([stage])
    for (const { file } of candidate.files) {
      let dir = path.dirname(path.join(stage, file))
      while (dir !== stage) {
        folders.add(dir)
        dir = path.dirname(dir)
      }
    }
    for (const dir of folders) {
      fs.chmodSync(dir, 0o500)
      sealed.push(dir)
    }
    fs.renameSync(stage, target)
  } catch (error) {
    for (const dir of sealed) fs.chmodSync(dir, 0o700)
    fs.rmSync(stage, { recursive: true, force: true })
    throw error
  }
  return previewRelease(env, { id: candidate.id })
}

export async function switchRelease(review: ReleaseReview, rollback: boolean, probe: Probe) {
  const { status, env, runtime } = review
  const next = rollback ? status.previous : status.candidate?.staged && status.candidate.id
  if (!next || next === status.active) throw Error('Choose a different verified release.')
  if (fs.lstatSync(path.join(review.config.players, '.running'), { throwIfNoEntry: false }))
    throw Error('Stop the managed service before switching releases.')
  const unlock = serviceLock(env.releases)
  try {
    recheck(review)
    const root = releasePath(env.releases, next)
    verifyRelease(root, runtime, next)
    await probe(root, env.operator)
    recheck(review)
    verifyRelease(root, runtime, next)
    const file = path.join(env.releases, 'active.json')
    const pointer = { version: 1, active: next, previous: status.active }
    withStagedFile(file, JSON.stringify(pointer) + '\n', (tmp) => fs.renameSync(tmp, file), 0o600)
  } finally {
    unlock()
  }
  return previewRelease(env)
}
