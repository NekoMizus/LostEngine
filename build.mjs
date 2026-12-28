import { build } from 'esbuild'
await build({
  entryPoints: ['apps/desktop/main.ts', 'apps/desktop/preload.ts', 'apps/desktop/worker.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node24',
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  sourcemap: true,
})

// Optional integration built from the local, trusted checkout, never a user-opened Content folder.
import fs from 'node:fs'
import path from 'node:path'
import { runtimes } from './packages/revisions/index.ts'
import { checkEngine, checkClient, compilerDigest } from './packages/packer/runtime.ts'
import { runtime, gameFiles } from './runtime.mjs'
fs.cpSync('packages/cache/names', 'dist/names', { recursive: true })
async function compiler(engine, target) {
  await build({
    stdin: {
      contents: `
      import Packer from './tools/pack/core/Packer.ts'
      export { default as BlobStore } from './src/io/BlobStore.ts'
      export { default as FileStream } from './src/io/FileStream.ts'
      export { Packer }
      import './tools/pack/Pipeline.ts'
      if (process.env.LOSTENGINE_PACK==='1' && !process.env.PACK_COMPILER) {
        const packer=new Packer({src:'content',out:'data/pack',verify:false,verifyFolder:false,verifyPack:false,log:console.log})
        await packer.build()
      }
    `,
      resolveDir: engine,
      loader: 'ts',
    },
    outfile: target,
    nodePaths: [path.resolve('node_modules')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['node-forge', 'jimp', 'kleur', '@lostcityrs/runescript'],
    // Keep the codec cycle in a single ESM graph. A lazy bundle would await its own init.
    plugins: [
      {
        name: 'static-pipeline',
        setup(builder) {
          // Keep the script compiler isolated but in the packer's process tree. Electron's
          // fork can lose the final IPC close event, and killing a packer would orphan it.
          builder.onLoad({ filter: /\/script\/Compiler\.ts$/ }, ({ path }) => {
            const code = fs.readFileSync(path, 'utf8')
            if (!code.includes('fork(fileURLToPath(import.meta.url)')) return
            return {
              loader: 'ts',
              contents:
                "import {Worker, parentPort, workerData} from 'node:worker_threads'\n" +
                code
                  .replace(
                    /if \(process\.env\.PACK_COMPILER === '1' && process\.send\) \{[\s\S]*?\n\}/,
                    "if (process.env.PACK_COMPILER === '1') parentPort.postMessage(compile(workerData))",
                  )
                  .replace(
                    /const child = fork\(fileURLToPath\(import\.meta\.url\).*?;/,
                    "const child = new Worker(new URL(import.meta.url), { workerData: task, stdout: true, stderr: true, env: { ...process.env, PACK_COMPILER: '1' } });",
                  )
                  .replace("child.once('close'", "child.once('exit'")
                  .replace('child.send(task);', ''),
            }
          })
          builder.onLoad({ filter: /\/core\/Packer\.ts$/ }, ({ path }) => ({
            loader: 'ts',
            contents:
              "import {runPipeline} from '#tools/pack/Pipeline.js'\n" +
              fs
                .readFileSync(path, 'utf8')
                .replace("const { runPipeline } = await import('#tools/pack/Pipeline.js');", ''),
          }))
        },
      },
    ],
  })
}

for (const adapter of runtimes) {
  const { revision } = adapter
  const directory = path.resolve('dist', adapter.directory)
  const shared = '.ai/LostCity/Engine'
  const preferred = revision === 289 ? shared : shared + '-' + revision
  const engine = path.resolve(
    process.env['LOSTENGINE_ENGINE_' + revision] || (fs.existsSync(preferred) ? preferred : shared),
  )
  const client = path.resolve(process.env['LOSTENGINE_CLIENT_' + revision] || engine)
  fs.mkdirSync(directory, { recursive: true })
  const info = { revision, version: adapter.version }
  const target = path.join(directory, adapter.compiler)
  for (const file of [
    adapter.compiler,
    adapter.launcher,
    'integration.json',
    'runtime',
    'runtime-debug',
    'controls.mjs',
    'wordenc',
    'bzip2.wasm',
  ]) {
    fs.rmSync(path.join(directory, file), { force: true, recursive: true })
  }
  if (revision === 289) fs.rmSync('dist/game-files.json', { force: true })
  if (process.env.LOSTENGINE_STANDALONE === '1') {
    info.compileIssue = 'Standalone build. Rebuild with Engine-TS ' + revision + ' to compile.'
  } else {
    try {
      if (!fs.existsSync(engine))
        throw Error(
          'Missing Engine-TS ' + revision + '. Set LOSTENGINE_ENGINE_' + revision + ' at build time.',
        )
      checkEngine(adapter, fs.realpathSync(engine))
    } catch (error) {
      info.compileIssue = error.message
    }
    try {
      if (!fs.existsSync(client)) throw Error('Set LOSTENGINE_CLIENT_' + revision + ' at build time.')
      const root = fs.realpathSync(client)
      info.clientDigest = checkClient(root, revision)
      info.clientRoot = path.relative(directory, root)
    } catch (error) {
      info.playIssue = 'Client ' + revision + ' unavailable. ' + error.message
    }
    if (!info.compileIssue) {
      await compiler(engine, target)
      fs.copyFileSync(
        path.join(engine, 'src/3rdparty/bzip2-wasm/bzip2-1.0.8/bzip2.wasm'),
        path.join(directory, 'bzip2.wasm'),
      )
      fs.copyFileSync(path.join(engine, 'data/raw/wordenc'), path.join(directory, 'wordenc'))
      info.compiler = compilerDigest(directory, adapter)
      await runtime(engine, directory)
      await runtime(engine, directory, true)
      if (revision === 289) await gameFiles()
      await build({
        entryPoints: ['apps/desktop/controls.mjs', 'apps/desktop/play.mjs'],
        bundle: true,
        platform: 'node',
        format: 'esm',
        target: 'node24',
        external: ['node-forge', './controls.mjs'],
        outdir: directory,
        outExtension: { '.js': '.mjs' },
      })
    }
  }
  fs.writeFileSync(path.join(directory, 'integration.json'), JSON.stringify(info))
  console.log(
    'Revision ' +
      revision +
      ' · ' +
      (info.compileIssue || 'compiler ready') +
      ' · ' +
      (info.playIssue || (info.compileIssue ? 'Play needs compiler' : 'Play ready')),
  )
}
