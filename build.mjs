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
const engine = path.resolve('.ai/LostCity/Engine')
const packer = path.join(engine, 'tools/pack/core/Packer.ts')
const config = path.join(engine, 'src/util/WorldConfig.ts')
const target = 'dist/engine289.mjs'
const useEngine =
  process.env.LOSTENGINE_STANDALONE !== '1' &&
  fs.existsSync(packer) &&
  fs.existsSync(config) &&
  /\brevision:\s*289\b/.test(fs.readFileSync(config, 'utf8'))
if (useEngine) {
  const { runtime, gameFiles } = await import('./runtime.mjs')
  await runtime(engine)
  await runtime(engine, true)
  await gameFiles()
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
  fs.copyFileSync(path.join(engine, 'src/3rdparty/bzip2-wasm/bzip2-1.0.8/bzip2.wasm'), 'dist/bzip2.wasm')
  fs.copyFileSync(path.join(engine, 'data/raw/wordenc'), 'dist/wordenc')
} else {
  if (fs.existsSync(target)) fs.unlinkSync(target)
  console.log('Standalone mode. Full compilation and play require .ai/LostCity/Engine revision 289.')
}
fs.copyFileSync('apps/desktop/play.mjs', 'dist/play.mjs')
await build({
  entryPoints: ['apps/desktop/controls.mjs'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  outfile: 'dist/controls.mjs',
})
