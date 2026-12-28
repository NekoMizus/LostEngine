// Compile the local runtime without executing its setup scripts or writing into Engine.
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
export async function runtime(engine, directory, debug = false) {
  const root = path.join(engine, 'src')
  const outdir = path.resolve(directory, debug ? 'runtime-debug' : 'runtime')
  const input = 'if (isClientConnected(player) && player.decodeIn()) {'
  const output = 'player.encodeOut();'
  const message = "socket.on('message', (message: Buffer<ArrayBufferLike>) => {"
  const world = fs.readFileSync(path.join(root, 'engine/World.ts'), 'utf8')
  const web = fs.readFileSync(path.join(root, 'web.ts'), 'utf8')
  const buffer = 'client.buffer(message);'
  const hudHooks =
    world.includes(input) && world.includes(output) && web.includes(message) && web.includes(buffer)
  await build({
    entryPoints: ['apps/desktop/hud-server.mjs'],
    outfile: path.join(outdir, 'hud.js'),
    bundle: true,
    external: ['#/*'],
    platform: 'node',
    format: 'esm',
    target: 'node24',
  })
  await build({
    entryPoints: ['apps/desktop/hud-player.ts'],
    outdir,
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
  })
  const entries = fs
    .readdirSync(root, { recursive: true })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => path.join(root, f))
  await build({
    entryPoints: entries,
    outdir,
    outbase: root,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    plugins: [
      {
        name: 'local-world',
        setup(builder) {
          builder.onLoad({ filter: /\.ts$/ }, ({ path: file }) => {
            let code = fs
              .readFileSync(file, 'utf8')
              .replaceAll(".ts', import.meta.url)", ".js', import.meta.url)")
              .replace(
                "fs.readFileSync('data/config/private.pem',",
                'fs.readFileSync(process.env.LOSTENGINE_LOCAL_KEY,',
              )
            if (debug && file === path.join(root, 'engine/script/ScriptRunner.ts')) {
              const at = 'state.opcount++;'
              code = code.includes(at)
                ? code.replace(at, 'globalThis.lostDebug?.before(state); ' + at)
                : "throw Error('This Engine has no supported instruction hook.')\n" + code
            }
            if (debug && file === path.join(root, 'engine/World.ts')) {
              // Exclude time spent paused from tick scheduling. No catch-up burst on resume.
              const start = /const start: number = Date\.now\(\);(?=\s+const drift:)/
              const tick = 'this.currentTick++;'
              if (!start.test(code) || !code.includes(tick))
                code = "throw Error('This Engine has no supported debug clock.')\n" + code
              else
                code = code.replace(start, 'let start: number = Date.now();').replace(
                  tick,
                  `
                  const delay = globalThis.lostDebug?.takeDelay() ?? 0;
                  this.nextTick += delay;
                  start += delay;
                  this.currentTick++;
                `,
                )
            }
            if (hudHooks && file === path.join(root, 'engine/World.ts')) {
              code =
                "import { hud } from '#/hud.js'\n" +
                code
                  .replace(input, input + ' hud.input?.(player);')
                  .replace(output, output + ' hud.output?.(player);')
            }
            if (file === path.join(root, 'web.ts')) {
              // Keep the client's routes, omit the management listener and restrict the bind address.
              code = code
                .split('export async function startWeb()')[0]
                .replace(/^import .*setupRoutes.*$/m, '')
                .replace(/^import .*prom-client.*$/m, '')
              if (hudHooks)
                code = code
                  .replace(message, "socket.on('message',(message,binary)=>{")
                  .replace(buffer, 'if(!binary){ hud.receive?.(client,socket,message); return; } ' + buffer)
              code += `import { hud } from '#/hud.js'
            export async function startWeb(){
            await hud.start(fastify,${hudHooks})
            const address=await fastify.listen({port:0,host:'127.0.0.1'})
            Environment.web.allowedOrigin=address
            return address
          }`
            }
            return { loader: 'ts', contents: code }
          })
        },
      },
    ],
  })
  fs.cpSync(path.join(root, '3rdparty'), path.join(outdir, '3rdparty'), { recursive: true })
  fs.writeFileSync(
    path.join(outdir, 'package.json'),
    JSON.stringify({ type: 'module', imports: { '#/*': './*', '#3rdparty/*': './3rdparty/*' } }),
  )
}

// Trace the production world including its worker entry points. Keep Node's module
// layout (and the Engine's cyclic imports) instead of shipping the editor tree.
export async function gameFiles() {
  const { metafile } = await build({
    entryPoints: [
      'engine/World',
      'web',
      'engine/OnDemandThread',
      'server/login/LoginThread',
      'server/friend/FriendThread',
      'server/logger/LoggerThread',
    ].map((file) => 'dist/runtime/' + file + '.js'),
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
    outdir: 'dist/trace',
    write: false,
    metafile: true,
  })
  const files = new Set([
    'dist/runtime/package.json',
    'dist/runtime/hud-player.js',
    'dist/runtime/3rdparty/bzip2-wasm/bzip2-1.0.8/bzip2.wasm',
    'dist/runtime/3rdparty/bzip2-wasm/LICENSE',
    'LICENSE',
    'THIRD_PARTY_NOTICES.txt',
    'dist/start.mjs',
    'dist/START.txt',
  ])
  const visited = new Set()
  for (const file of Object.keys(metafile.inputs)) {
    if (!/^(?:dist\/runtime|node_modules)\/.+\.(?:[cm]?js|json)$/.test(file))
      throw Error('Unexpected game dependency ' + file)
    files.add(file)
    for (let dir = path.posix.dirname(file); dir.startsWith('node_modules/'); dir = path.posix.dirname(dir)) {
      if (visited.has(dir)) break
      visited.add(dir)
      if (!fs.existsSync(dir + '/package.json')) continue
      files.add(dir + '/package.json')
      const entries = fs.readdirSync(dir)
      const notices = entries.filter((name) =>
        /^(?:license|licence|notice|copying|copyright)(?:[.-][\w.-]+)?$/i.test(name),
      )
      // Some dependencies publish their license only in the package README.
      if (!notices.length) notices.push(...entries.filter((name) => /^readme\.md$/i.test(name)))
      for (const name of notices) if (fs.statSync(dir + '/' + name).isFile()) files.add(dir + '/' + name)
    }
  }
  await build({
    entryPoints: ['packages/packer/start.ts', 'packages/packer/check-world.ts'],
    outdir: 'dist',
    outExtension: { '.js': '.mjs' },
    external: ['node-forge'],
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'esm',
  })
  fs.copyFileSync('packages/packer/START.txt', 'dist/START.txt')
  fs.writeFileSync('dist/game-files.json', JSON.stringify([...files].sort()))
}
