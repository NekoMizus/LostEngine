import fs from 'node:fs'
import path from 'node:path'
import { runtimeAdapter, type RuntimeAdapter } from '../revisions/index.ts'
import { clientFiles, digest, measure, operatorFiles, regular } from './inventory.ts'

// Only trusted build inputs can produce this descriptor. The desktop never
// resolves a compiler, launcher, or client from a Content setting.
export type Integration = {
  revision: number
  version: number
  compiler?: string
  compileIssue?: string
  playIssue?: string
  clientRoot?: string
  clientDigest?: string
}

function fingerprint(root: string, files: string[]) {
  return digest(JSON.stringify(files.map((file) => measure(root, file))))
}

export function checkEngine(adapter: RuntimeAdapter, root: string) {
  const { revision } = adapter
  regular(root, 'tools/pack/core/Packer.ts')
  const config = fs.readFileSync(regular(root, 'src/util/WorldConfig.ts'), 'utf8')
  const marker = /\bengine\s*:\s*\{\s*revision\s*:\s*(\d+(?:\.\d+)?)\b/.exec(config)
  if (Number(marker?.[1]) !== revision)
    throw Error('Expected Engine ' + revision + ', found ' + (marker?.[1] ?? 'no revision') + '.')
  if (revision === 289) {
    for (const file of [
      'package.json',
      'tools/pack/Pipeline.ts',
      'src/io/BlobStore.ts',
      'src/io/FileStream.ts',
      'data/raw/wordenc',
      'src/3rdparty/bzip2-wasm/bzip2-1.0.8/bzip2.wasm',
      'src/engine/World.ts',
      'src/web.ts',
    ])
      regular(root, file)
  }
  if (revision === 291) {
    // Engine-TS 4da090d. A matching revision alone doesn't prove that a
    // different compiler and store layout are supported.
    const files = ['package.json', 'tsconfig.json', 'data/raw/wordenc']
    for (const dir of ['src', 'tools/pack']) {
      for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true, withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw Error('Linked 291 Engine input.')
        if (entry.isFile())
          files.push(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
      }
    }
    if (
      fingerprint(root, files.sort()) !== '85d1f7f57bb1ff570fd094e842ea1562a5e781b7f2b5f47f9f5d5e4a82d27247'
    )
      throw Error('Use the verified 291 Engine-TS snapshot 4da090d.')
  }
}

export function checkClient(root: string, revision: number) {
  operatorFiles(root, revision)
  const value = fingerprint(root, clientFiles)
  if (revision === 291 && value !== 'd60f5508a2a5ef020c39bb26df86083f79e869c82f7f7741e72ec8ad56d993b5')
    throw Error('Use the verified 291 client files from Engine-TS 4da090d.')
  return value
}

export function compilerDigest(directory: string, adapter: RuntimeAdapter) {
  return fingerprint(directory, [adapter.compiler, 'bzip2.wasm', 'wordenc'])
}

export function compilerFor(dist: string, revision: number) {
  const adapter = runtimeAdapter(revision)
  if (!adapter) throw Error('Revision ' + revision + ' supports map packing only.')
  const directory = path.resolve(dist, adapter.directory)
  let info: Integration
  try {
    info = JSON.parse(fs.readFileSync(regular(directory, 'integration.json'), 'utf8'))
    if (info.revision !== revision || info.version !== adapter.version) throw Error()
  } catch {
    throw Error('Rebuild the editor with Engine-TS ' + revision + '.')
  }
  if (info.compileIssue) throw Error(info.compileIssue)
  if (compilerDigest(directory, adapter) !== info.compiler)
    throw Error('Compiler mismatch. Rebuild with Engine-TS ' + revision + '.')
  return { adapter, directory, info }
}

export function localClient(directory: string, info: Integration) {
  if (info.playIssue) throw Error(info.playIssue)
  if (!info.clientRoot || !info.clientDigest)
    throw Error('Missing client for revision ' + info.revision + '.')
  const root = path.resolve(directory, info.clientRoot)
  if (checkClient(root, info.revision) !== info.clientDigest)
    throw Error('Client changed. Rebuild with the matching revision ' + info.revision + ' client.')
  return root
}

export function capabilities(dist: string, revision: number) {
  let canCompile = false
  try {
    const { adapter, directory, info } = compilerFor(dist, revision)
    canCompile = true
    localClient(directory, info)
    for (const file of [
      adapter.launcher,
      'controls.mjs',
      'runtime/engine/World.js',
      'runtime/web.js',
      'runtime-debug/engine/World.js',
    ])
      regular(directory, file)
    return { canCompile, canPlay: true }
  } catch (error) {
    const reason = (error as Error).message
    return {
      canCompile,
      canPlay: false,
      compileReason: canCompile ? undefined : reason,
      playReason: canCompile ? reason : 'Requires a working ' + revision + ' compiler.',
    }
  }
}
