import { detect } from '../revisions/detect.ts'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { verifyStore, type BuildResult } from './build.ts'
import { filePath, walk } from '../core/files.ts'
const roots = [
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

// The original compiler can update pack IDs. Only let it operate on a private snapshot.
export function fullBuild(
  root: string,
  output: string,
  dist: string,
  revision?: number,
  previous?: string,
): BuildResult {
  if (detect(root, revision) !== 289) throw Error('Full builds require a revision 289 project')
  const bridge = path.resolve(dist, 'engine289.mjs')
  if (!fs.existsSync(bridge))
    throw Error('Full build requires Engine-TS 289 at build time. Map packing is available independently.')
  const stage = fs.mkdtempSync(path.join(output, 'project-'))
  try {
    const src = path.join(stage, 'content')
    const incremental = previous && fs.existsSync(path.join(previous, 'data/pack/.build/state'))
    if (incremental) {
      // Never hard-link previous outputs. The packer rewrites indexes and appends sectors in place.
      const previousRoot = fs.realpathSync(previous)
      for (const rel of walk(previousRoot, 'data/pack')) {
        const target = path.join(stage, rel)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(filePath(previousRoot, rel), target, fs.constants.COPYFILE_FICLONE)
      }
    }
    for (const dir of roots) {
      for (const rel of walk(root, dir)) {
        const target = path.join(src, rel)
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(filePath(root, rel), target, fs.constants.COPYFILE_FICLONE)
      }
    }
    fs.mkdirSync(path.join(stage, 'data/raw'), { recursive: true })
    fs.copyFileSync(path.resolve(dist, 'wordenc'), path.join(stage, 'data/raw/wordenc'))
    fs.mkdirSync(path.join(stage, 'tools/pack'), { recursive: true })
    const built = spawnSync(process.execPath, [bridge], {
      cwd: stage,
      shell: false,
      timeout: 240000,
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf8',
      env: { ...process.env, PACK_COMPILER: '', ELECTRON_RUN_AS_NODE: '1', LOSTENGINE_PACK: '1' },
    })
    const log =
      (incremental ? 'Incremental' : 'Clean') + ' project build\n' + built.stdout + '\n' + built.stderr
    if (built.error || built.status !== 0)
      throw Error((built.error?.message || log.trim() || 'Pack failed').slice(-1800))
    const maps = verifyStore(src, path.join(stage, 'data/pack/server/maps'))
    fs.writeFileSync(path.join(stage, 'build.log'), log)
    return { ...maps, full: true, output: stage, log: log.trim().slice(-2400) }
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true })
    throw e
  }
}
