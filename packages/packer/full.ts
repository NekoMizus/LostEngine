import { compileHud } from '../core/create-hud.ts'
import { hudData, hudFile } from '../formats/hud.ts'
import { compilerFor } from './runtime.ts'
import { digest } from './inventory.ts'
import { detect } from '../revisions/detect.ts'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { verifyStore, type BuildResult } from './build.ts'
import { filePath, walk } from '../core/files.ts'
export const roots = [
  'scripts',
  'maps',
  'models',
  'songs',
  'jingles',
  'synth',
  'sprites',
  'textures',
  'fonts',
  'title',
  'binary',
  'pack',
]

function reusable(previous: string, key: string) {
  try {
    return (
      fs.existsSync(path.join(previous, 'data/pack/.build/state')) &&
      fs.readFileSync(filePath(fs.realpathSync(previous), 'stage.key'), 'utf8') === key
    )
  } catch {
    return false
  }
}

// The original compiler can update pack IDs. Only let it operate on a private snapshot.
export async function fullBuild(
  root: string,
  output: string,
  dist: string,
  revision?: number,
  previous?: string,
  options?: { prepare?: (copy: string) => void | Promise<void>; signal?: AbortSignal },
): Promise<BuildResult> {
  root = fs.realpathSync(root)
  revision = detect(root, revision)
  const { adapter, directory, info } = compilerFor(dist, revision)
  const bridge = path.join(directory, adapter.compiler)
  const stageKey = digest(JSON.stringify([root, revision, adapter.version, info.compiler]))
  const stage = fs.mkdtempSync(path.join(output, 'project-'))
  try {
    const src = path.join(stage, 'content')
    const incremental = previous && reusable(previous, stageKey)
    if (previous && incremental) {
      // Never hard-link previous outputs. The packer rewrites indexes and appends sectors in place.
      const previousRoot = fs.realpathSync(previous)
      for (const rel of walk(previousRoot, 'data/pack')) {
        const target = path.join(stage, rel)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(filePath(previousRoot, rel), target, fs.constants.COPYFILE_FICLONE)
      }
    }
    // The source walker skips file links. Never turn a linked HUD into a silent disable.
    if (fs.lstatSync(path.join(root, hudFile), { throwIfNoEntry: false })) filePath(root, hudFile)
    for (const dir of roots) {
      for (const rel of walk(root, dir)) {
        const target = path.join(src, rel)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(filePath(root, rel), target, fs.constants.COPYFILE_FICLONE)
      }
    }
    options?.signal?.throwIfAborted()
    await options?.prepare?.(src)
    fs.mkdirSync(path.join(stage, 'data/raw'), { recursive: true })
    fs.writeFileSync(path.join(stage, hudData), JSON.stringify((await compileHud(src)) ?? null))
    options?.signal?.throwIfAborted()
    fs.copyFileSync(path.join(directory, 'wordenc'), path.join(stage, 'data/raw/wordenc'))
    fs.mkdirSync(path.join(stage, 'tools/pack'), { recursive: true })
    const log = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [bridge],
        {
          cwd: stage,
          shell: false,
          timeout: 240000,
          maxBuffer: 8 * 1024 * 1024,
          encoding: 'utf8',
          env: {
            ...process.env,
            ENGINE_REVISION: String(revision),
            PACK_COMPILER: '',
            ELECTRON_RUN_AS_NODE: '1',
            LOSTENGINE_PACK: '1',
          },
        },
        (error, stdout, stderr) => {
          options?.signal?.removeEventListener('abort', cancel)
          const log = (incremental ? 'Incremental' : 'Clean') + ' project build\n' + stdout + '\n' + stderr
          if (options?.signal?.aborted) reject(Error('Compilation cancelled.'))
          else if (error) reject(Error((log.trim().length > 32 ? log.trim() : error.message).slice(-2400)))
          else resolve(log)
        },
      )
      // Wait for the compiler to exit before removing its working directory.
      const cancel = () => child.kill('SIGKILL')
      options?.signal?.addEventListener('abort', cancel, { once: true })
    })
    const maps = verifyStore(src, path.join(stage, 'data/pack/server/maps'), revision)
    fs.writeFileSync(path.join(stage, 'stage.key'), stageKey)
    fs.writeFileSync(path.join(stage, 'build.log'), log)
    return { ...maps, revision, full: true, output: stage, log: log.trim().slice(-2400) }
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true })
    throw e
  }
}
